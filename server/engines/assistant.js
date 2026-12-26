// Assistant engine: answers the media buyer's questions from the project's REAL data. Deterministic, bilingual (en/ar).
// An LLM (optional) only rephrases/extends this grounded answer; it never replaces it.
import { simulateBudget, PRESETS } from './budget.js';
import { summarize } from './performance.js';

const r2 = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d);

export const INTENTS = [
  { key: 'stop_ad', re: /\b(stop|pause|kill|turn off)\b|أوقف|ايقاف|إيقاف|اوقف/i },
  { key: 'increase_budget', re: /(increase|raise|boost|up)\W+(the\W+)?budget|budget\W+(increase|up)|زيادة\W+الميزانية|ارفع\W+الميزانية|أزيد|ازيد/i },
  { key: 'cpa_increasing', re: /cpa\W+.*(increas|ris|up|high|jump|worse)|why\W+.*cpa|لماذا\W+.*cpa|ارتفاع\W+.*cpa|cpa\W+.*(ارتفع|يرتفع|زاد|يزيد)/i },
  { key: 'distribute_budget', re: /(distribut|allocat|split)\w*|remaining\W+budget|وزع|توزيع|الميزانية\W+المتبقية/i },
  { key: 'scale_which', re: /scale|توسع|توسّع|أوسع|اوسع|أوسّع|اوسّع/i },
  { key: 'best_creative', re: /best\W+.*(creative|ad)\b|which\W+(creative|ad)|top\W+(creative|ad)|أفضل\W+.*(إعلان|اعلان|إبداع|ابداع|كرييتف)/i },
  { key: 'next_test', re: /(test|try)\W+.*next|next\W+test|what\W+.*test|ماذا\W+.*(اختبر|أختبر)|الاختبار\W+التالي|أختبر|اختبر/i },
  { key: 'profitable', re: /profit|مربح|ربح|ربحية/i },
  { key: 'structure', re: /structure|هيكل/i },
  { key: 'optimize_today', re: /optimi[sz]e|today|اليوم|حسّن|حسن|تحسين/i },
];
const stripMarks = (s) => String(s).replace(/[ً-ْـ]/g, ''); // Arabic diacritics/tatweel
export const detectIntent = (q) => (INTENTS.find((i) => i.re.test(stripMarks(q))) ?? { key: 'help' }).key;

const FIX_FOR = {
  LOW_CTR: ['test 3-5 new hooks/angles on the same offer (the ad is not earning clicks)', 'اختبر 3-5 خطافات/زوايا جديدة لنفس العرض (الإعلان لا يجذب نقرات)'],
  HIGH_CPC: ['test a broader audience or a creative with a higher CTR to lower click cost', 'اختبر جمهورًا أوسع أو إعلانًا بنقرات أعلى لخفض تكلفة النقرة'],
  LOW_LPV_RATE: ['test page speed and the pixel firing before changing any creative', 'اختبر سرعة الصفحة وعمل البيكسل قبل تغيير أي إعلان'],
  LOW_ATC_RATE: ['test a landing page / offer variant (message match with the ad, price presentation)', 'اختبر نسخة من صفحة الهبوط أو العرض (تطابق رسالة الإعلان، عرض السعر)'],
  LOW_CHECKOUT_RATE: ['test a simpler cart and showing the total cost earlier', 'اختبر سلة أبسط وإظهار التكلفة الإجمالية مبكرًا'],
  LOW_PURCHASE_CONVERSION: ['test the checkout flow (fields, payment options) and verify purchase tracking against real orders', 'اختبر مسار الدفع (الحقول، طرق الدفع) وتحقق من تتبع الشراء مقابل الطلبات الفعلية'],
  HIGH_FREQUENCY: ['refresh creatives or widen the audience', 'جدّد الإعلانات أو وسّع الجمهور'],
  HIGH_CPA: ['fix the weakest funnel step first', 'عالج أضعف خطوة في القمع أولًا'],
  NO_PURCHASES: ['verify purchase tracking, then the offer', 'تحقق من تتبع الشراء ثم من العرض'],
};

function confidenceOf(ctx) {
  const t = ctx.totals;
  if (!ctx.hasData || !t) return 'none';
  if (t.purchases >= 10 && t.days >= 5) return 'high';
  if (t.purchases >= 5) return 'medium';
  return 'low';
}

export function answerQuestion(question, ctx) {
  const lang = ctx.lang === 'ar' ? 'ar' : 'en';
  const L = (en, ar) => (lang === 'ar' ? ar : en);
  const intent = detectIntent(question);
  const money = (n) => (n === null || n === undefined ? '—' : `${r2(n)} ${ctx.currency}`);
  const out = (title, lines, evidence = [], nextAction = null, extra = {}) => ({ intent, title, lines, evidence, confidence: confidenceOf(ctx), nextAction, grounded: true, ...extra });
  const noData = () => out(L('No performance data yet', 'لا توجد بيانات أداء بعد'),
    [L('There is no imported or synced advertising data for this project, so any answer would be generic.', 'لا توجد بيانات إعلانية مستوردة أو متزامنة لهذا المشروع، لذلك ستكون أي إجابة عامة.')],
    [], L('Import a CSV/Excel export or sync Meta, then ask again.', 'استورد ملف CSV/Excel أو زامن ميتا ثم اسأل مجددًا.'));
  const needsData = ['scale_which', 'cpa_increasing', 'best_creative', 'increase_budget', 'stop_ad', 'optimize_today'];
  if (needsData.includes(intent) && !ctx.hasData) return noData();

  const th = ctx.thresholds;
  const evalSpend = th ? 3 * th.targetCPA : null;
  const dec = (r) => r.decision?.decision;

  switch (intent) {
    case 'optimize_today': {
      const lines = []; const ev = [];
      for (const a of ctx.alerts.filter((x) => x.severity !== 'low').slice(0, 4)) lines.push(`${a.severity === 'high' ? '🔴' : '🟠'} ${a.message}`);
      for (const c of ctx.campaigns.filter((x) => ['STOP', 'PAUSE'].includes(dec(x))).slice(0, 3)) lines.push(L(`${dec(c)} "${c.name}": ${c.decision.reason}`, `${dec(c)} «${c.name}»: ${c.decision.reason}`));
      const top = ctx.campaigns[0];
      const issue = top?.diagnostics?.issues?.find((i) => i.severity === 'high') ?? top?.diagnostics?.issues?.[0];
      if (issue) lines.push(L(`Top-spend campaign "${top.name}": ${issue.observed} — ${issue.suggestedAction}`, `الحملة الأعلى إنفاقًا «${top.name}»: ${issue.observed} — ${issue.suggestedAction}`));
      if (!ctx.trackingVerified) lines.unshift(L('Tracking is not marked "Working": verify it before changing anything.', 'التتبع غير مضبوط على «يعمل»: تحقق منه قبل تغيير أي شيء.'));
      if (!lines.length) lines.push(L('No urgent issues found in the data. Keep monitoring; do not change budgets on a single day.', 'لا مشكلات عاجلة في البيانات. واصل المتابعة ولا تغيّر الميزانيات بناءً على يوم واحد.'));
      ev.push({ label: L('Spend', 'الإنفاق'), value: money(ctx.totals.spend) }, { label: 'CPA', value: money(ctx.totals.cpa) });
      return out(L('What to optimize today', 'ما الذي يجب تحسينه اليوم'), lines, ev, lines.length ? L('Start with the first item above.', 'ابدأ بأول بند أعلاه.') : null);
    }
    case 'next_test': {
      if (!ctx.product || ctx.unavailable) return out(L('Fix the economics first', 'أصلح الاقتصاديات أولًا'), [ctx.unavailable ?? L('Add a product with its costs and funnel rates; tests are judged against its break-even CPA.', 'أضف منتجًا بتكاليفه ونسب القمع؛ تُحكم الاختبارات بالنسبة إلى CPA التعادل.')], [], null);
      if (!ctx.hasData) {
        const p = ctx.testingPlan;
        const lines = p?.feasible
          ? [L(`Start the first test: ${p.structure.adSets} ad set(s) x ${p.structure.adsPerAdSet} ads, ${p.structure.budgetType}, ${money(p.budget.dailyTotal)}/day for ${p.duration.initialDays} days (total ${money(p.budget.totalTestingBudget)}).`, `ابدأ أول اختبار: ${p.structure.adSets} مجموعة × ${p.structure.adsPerAdSet} إعلانات، ${p.structure.budgetType}، ${money(p.budget.dailyTotal)} يوميًا لمدة ${p.duration.initialDays} أيام (الإجمالي ${money(p.budget.totalTestingBudget)}).`)]
          : [L('Set a testing budget and daily limit so a plan can be generated.', 'حدد ميزانية اختبار وحدًا يوميًا ليُنشأ تخطيط.')];
        return out(L('Your first test', 'اختبارك الأول'), lines, [], L('Open the Testing Planner and save the plan.', 'افتح مخطط الاختبار واحفظ الخطة.'));
      }
      const lines = [];
      if (!ctx.trackingVerified) lines.push(L('Before testing anything new, verify conversion tracking: results are not trustworthy otherwise.', 'قبل اختبار أي شيء جديد تحقق من تتبع التحويلات؛ النتائج غير موثوقة بدونه.'));
      const issues = ctx.campaigns.flatMap((c) => (c.diagnostics?.issues ?? []).map((i) => ({ ...i, campaign: c.name }))).sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1));
      const first = issues.find((i) => FIX_FOR[i.code]);
      if (first) lines.push(L(`Weakest point: ${first.observed} → ${FIX_FOR[first.code][0]}.`, `أضعف نقطة: ${first.observed} ← ${FIX_FOR[first.code][1]}.`));
      const winner = ctx.scaling?.winners?.winningAds?.[0];
      if (winner) lines.push(L(`Build 2 variations of the winning ad "${winner.name}" (new hook, new first 3 seconds, different CTA) to protect against fatigue.`, `ابنِ نسختين من الإعلان الرابح «${winner.name}» (خطاف جديد، أول 3 ثوانٍ مختلفة، دعوة إجراء مختلفة) للحماية من الإرهاق.`));
      else lines.push(L('No proven winner yet: test a new angle (problem/solution, social proof, demo) against your current best ad.', 'لا رابح مثبتًا بعد: اختبر زاوية جديدة (مشكلة/حل، إثبات اجتماعي، عرض) مقابل أفضل إعلان حالي.'));
      return out(L('What to test next', 'ما الذي تختبره تاليًا'), lines, [{ label: 'CPA', value: money(ctx.totals.cpa) }, { label: L('Target CPA', 'CPA المستهدف'), value: money(th?.targetCPA) }], L('Change one variable per test so the result is readable.', 'غيّر متغيرًا واحدًا في كل اختبار ليكون الناتج مقروءًا.'));
    }
    case 'scale_which': {
      const w = ctx.scaling?.winners;
      const winners = [...(w?.winningCampaigns ?? []), ...(w?.winningAdSets ?? [])];
      if (!winners.length) {
        const near = ctx.campaigns.filter((c) => c.cpa !== null && th && c.cpa <= th.targetCPA).slice(0, 3);
        const lines = [L('No campaign qualifies for scaling yet (needs enough data, at least 3 days, CPA within target with confidence and positive estimated profit).', 'لا حملة مؤهلة للتوسّع بعد (يلزم بيانات كافية وثلاثة أيام على الأقل وCPA ضمن الهدف بثقة وربح مقدّر موجب).')];
        for (const c of near) lines.push(L(`"${c.name}" looks promising (CPA ${money(c.cpa)}) but has ${c.purchases} purchases over ${c.days} day(s): keep it running.`, `«${c.name}» تبدو واعدة (CPA ${money(c.cpa)}) لكن لديها ${c.purchases} عملية شراء خلال ${c.days} يوم: واصل تشغيلها.`));
        return out(L('Nothing to scale yet', 'لا شيء للتوسّع بعد'), lines, [], L('Keep testing; do not scale on one good day.', 'واصل الاختبار ولا توسّع بناءً على يوم جيد واحد.'));
      }
      const lines = winners.map((x) => L(`"${x.name}": CPA ${money(x.cpa)} on ${x.purchases} purchases over ${x.days} days.`, `«${x.name}»: CPA ${money(x.cpa)} على ${x.purchases} عملية شراء خلال ${x.days} أيام.`));
      const cons = ctx.scaling.scenarios?.find((s) => s.key === 'conservative');
      if (cons) lines.push(L(`Conservative step: ${money(cons.currentDailyBudget)} → ${money(cons.recommendedDailyBudget)}/day (+${cons.increasePct}%), then re-check after 3 days.`, `خطوة متحفظة: من ${money(cons.currentDailyBudget)} إلى ${money(cons.recommendedDailyBudget)} يوميًا (+${cons.increasePct}%) ثم أعد الفحص بعد 3 أيام.`));
      return out(L('Campaigns to scale', 'الحملات المرشحة للتوسّع'), lines, [], L('See the Scaling Center for the full plan and the assumptions behind the numbers.', 'راجع مركز التوسّع للخطة الكاملة والافتراضات خلف الأرقام.'));
    }
    case 'cpa_increasing': {
      const dates = [...new Set(ctx.series.map((s) => s.date))].sort();
      if (dates.length < 4) return out(L('Not enough days to compare', 'أيام غير كافية للمقارنة'), [L('Not enough data to make a reliable decision: at least 4 days are needed to compare a recent period with the one before it.', 'Not enough data to make a reliable decision. يلزم 4 أيام على الأقل لمقارنة فترة حديثة بالتي قبلها.')], [], L('Import more days.', 'استورد المزيد من الأيام.'));
      const half = Math.min(3, Math.floor(dates.length / 2));
      const recentSet = new Set(dates.slice(-half)); const priorSet = new Set(dates.slice(-2 * half, -half));
      const a = summarize(ctx.rawRows.filter((x) => priorSet.has(x.date))); const b = summarize(ctx.rawRows.filter((x) => recentSet.has(x.date)));
      if (!a.cpa || !b.cpa) return out(L('Cannot compare CPA', 'لا يمكن مقارنة CPA'), [L('One of the two periods has no purchases, so CPA cannot be compared.', 'إحدى الفترتين بلا عمليات شراء، لذلك لا يمكن مقارنة CPA.')], [{ label: L('Recent purchases', 'مشتريات الفترة الحديثة'), value: b.purchases }, { label: L('Previous purchases', 'مشتريات الفترة السابقة'), value: a.purchases }], null);
      const chg = (b.cpa / a.cpa - 1) * 100;
      const ev = [{ label: 'CPA', value: `${money(a.cpa)} → ${money(b.cpa)} (${chg >= 0 ? '+' : ''}${r2(chg, 1)}%)` }, { label: 'CPM', value: `${a.cpm} → ${b.cpm}` }, { label: 'CTR', value: `${r2(a.ctr * 100, 2)}% → ${r2(b.ctr * 100, 2)}%` }, { label: L('Click→purchase', 'نقرة→شراء'), value: `${r2(a.conversionRate * 100, 2)}% → ${r2(b.conversionRate * 100, 2)}%` }];
      if (chg <= 5) return out(L('CPA is not rising', 'CPA لا يرتفع'), [L(`CPA changed ${r2(chg, 1)}% versus the previous ${half} day(s): no meaningful increase.`, `تغيّر CPA بنسبة ${r2(chg, 1)}% مقارنة بآخر ${half} أيام: لا زيادة ذات معنى.`)], ev, null);
      // CPA = CPM/1000 / (CTR * click->purchase). Each factor's contribution to the ratio:
      const parts = [
        { k: 'CPM', f: b.cpm / a.cpm, en: 'auction cost per 1000 impressions rose (audience competition/season)', ar: 'ارتفعت تكلفة الألف ظهور (منافسة على الجمهور/موسم)' },
        { k: 'CTR', f: a.ctr / b.ctr, en: 'fewer people click (creative fatigue or weaker hook)', ar: 'قلّ عدد من ينقرون (إرهاق الإعلان أو خطاف أضعف)' },
        { k: 'CONV', f: a.conversionRate / b.conversionRate, en: 'fewer clickers buy (landing page, offer, checkout or tracking)', ar: 'قلّ من يشترون بعد النقر (صفحة الهبوط أو العرض أو الدفع أو التتبع)' },
      ].filter((p) => Number.isFinite(p.f) && p.f > 1.05).sort((x, y) => y.f - x.f);
      const lines = [L(`CPA rose ${r2(chg, 1)}% (${money(a.cpa)} → ${money(b.cpa)}).`, `ارتفع CPA بنسبة ${r2(chg, 1)}% (من ${money(a.cpa)} إلى ${money(b.cpa)}).`)];
      for (const p of parts) lines.push(L(`Likely driver (hypothesis): ${p.en} (this factor alone adds ~${r2((p.f - 1) * 100, 0)}%).`, `سبب محتمل (فرضية): ${p.ar} (هذا العامل وحده يضيف ~${r2((p.f - 1) * 100, 0)}%).`));
      if (!parts.length) lines.push(L('No single factor stands out; the rise may be noise at this volume.', 'لا يبرز عامل واحد؛ قد تكون الزيادة ضجيجًا عند هذا الحجم.'));
      return out(L('Why CPA is rising', 'لماذا يرتفع CPA'), lines, ev, L('Check the factor above first; these are correlations, not confirmed causes.', 'افحص العامل أعلاه أولًا؛ هذه ارتباطات وليست أسبابًا مؤكدة.'));
    }
    case 'best_creative': {
      const ranked = ctx.ads.filter((a) => a.purchases > 0).sort((a, b) => (b.estimatedNetProfit ?? -1e12) - (a.estimatedNetProfit ?? -1e12));
      if (!ranked.length) return out(L('No creative has purchases yet', 'لا إعلان لديه مشتريات بعد'), [L('No ad has recorded a purchase, so none can be called best.', 'لم يسجل أي إعلان عملية شراء، لذلك لا يمكن تسمية الأفضل.')], [], null);
      const b = ranked[0]; const enough = evalSpend && b.spend >= evalSpend && b.purchases >= 3;
      const lines = [L(`"${b.name}": ${b.purchases} purchases, CPA ${money(b.cpa)}, estimated net profit ${money(b.estimatedNetProfit)}.`, `«${b.name}»: ${b.purchases} عملية شراء، CPA ${money(b.cpa)}، صافي ربح مقدّر ${money(b.estimatedNetProfit)}.`)];
      if (!enough) lines.push(L('Caution: it has not yet reached the evaluation spend / 3 purchases, so this ranking may change.', 'تنبيه: لم يصل بعد إلى حد الإنفاق/3 مشتريات، لذلك قد يتغير الترتيب.'));
      return out(L('Best performing creative', 'أفضل إعلان أداءً'), lines, ranked.slice(0, 3).map((a) => ({ label: a.name, value: `CPA ${money(a.cpa)} · ${a.purchases}` })), L('Make variations of its hook/angle before the audience tires of it.', 'اصنع نسخًا من خطافه/زاويته قبل أن يمل الجمهور منه.'), { confidence: enough ? confidenceOf(ctx) : 'low' });
    }
    case 'increase_budget': {
      const d = ctx.totals.decision; const high = ctx.alerts.some((a) => a.severity === 'high');
      const has = (ctx.scaling?.winners?.winningCampaigns?.length ?? 0) + (ctx.scaling?.winners?.winningAdSets?.length ?? 0) > 0;
      const ev = [{ label: L('Account decision', 'قرار الحساب'), value: d?.decision ?? '—' }, { label: 'CPA', value: money(ctx.totals.cpa) }, { label: L('Break-even CPA', 'CPA التعادل'), value: money(th?.breakEvenCPA) }];
      if (!ctx.trackingVerified) return out(L('Not yet', 'ليس بعد'), [L('Tracking is not verified, so any budget increase would be a guess.', 'التتبع غير موثّق، لذلك أي زيادة في الميزانية ستكون تخمينًا.')], ev, L('Verify tracking first.', 'تحقق من التتبع أولًا.'));
      if (has && !high) {
        const cons = ctx.scaling.scenarios?.find((s) => s.key === 'conservative');
        return out(L('Yes, gradually', 'نعم، تدريجيًا'), [L(`A winner exists. Raise the winning ad set/campaign budget in steps of ~20% (${money(cons?.currentDailyBudget)} → ${money(cons?.recommendedDailyBudget)}/day) and re-check after 3 days. Never raise the whole account on one good day.`, `يوجد رابح. ارفع ميزانية المجموعة/الحملة الرابحة بخطوات ~20% (من ${money(cons?.currentDailyBudget)} إلى ${money(cons?.recommendedDailyBudget)} يوميًا) وأعد الفحص بعد 3 أيام. لا ترفع الحساب كله بناءً على يوم جيد واحد.`)], ev, L('Apply to the winner only.', 'طبّق على الرابح فقط.'));
      }
      return out(L('No', 'لا'), [high ? L('There are high-severity alerts open: resolve them first.', 'هناك تنبيهات عالية الخطورة مفتوحة: عالجها أولًا.') : L('No campaign has proven itself yet (enough data, ≥3 days, CPA within target, positive estimated profit).', 'لا حملة أثبتت نفسها بعد (بيانات كافية، ≥3 أيام، CPA ضمن الهدف، ربح مقدّر موجب).')], ev, L('Keep the budget; optimize the weakest funnel step.', 'أبقِ الميزانية وحسّن أضعف خطوة في القمع.'));
    }
    case 'stop_ad': {
      const q = String(question).toLowerCase();
      const match = ctx.ads.find((a) => a.name.toLowerCase().split(' › ').some((seg) => seg.length > 1 && q.includes(seg)));
      const list = match ? [match] : ctx.ads.filter((a) => ['STOP', 'PAUSE'].includes(dec(a))).slice(0, 5);
      if (!list.length) return out(L('No ad needs stopping', 'لا إعلان يحتاج إلى إيقاف'), [L('No ad currently meets the stop/pause criteria. Name an ad in your question to check it specifically.', 'لا إعلان يستوفي حاليًا معايير الإيقاف. اذكر اسم إعلان في سؤالك لفحصه تحديدًا.')], [], null);
      const lines = list.map((a) => L(`"${a.name}" → ${dec(a) ?? '—'}: ${a.decision?.reason ?? 'no decision available'}`, `«${a.name}» ← ${dec(a) ?? '—'}: ${a.decision?.reason ?? 'لا يوجد قرار'}`));
      return out(match ? L(`Should you stop "${match.name}"?`, `هل توقف «${match.name}»؟`) : L('Ads that meet the stop/pause criteria', 'إعلانات تستوفي معايير الإيقاف'), lines, [], list[0].decision?.nextAction ?? null, { confidence: list[0].decision?.confidence ?? confidenceOf(ctx) });
    }
    case 'profitable': {
      if (!ctx.product || !th) return out(L('Cannot judge profitability', 'لا يمكن الحكم على الربحية'), [ctx.unavailable ?? L('Add a product with costs first.', 'أضف منتجًا بتكاليفه أولًا.')], [], null);
      const lines = [L(`Break-even CPA is ${money(th.breakEvenCPA)} and target CPA ${money(th.targetCPA)} (after cancellations and returns).`, `CPA التعادل ${money(th.breakEvenCPA)} وCPA المستهدف ${money(th.targetCPA)} (بعد الإلغاءات والمرتجعات).`)];
      const ev = [{ label: L('Break-even CPA', 'CPA التعادل'), value: money(th.breakEvenCPA) }, { label: L('Break-even ROAS', 'ROAS التعادل'), value: th.breakEvenROAS ?? '—' }];
      if (ctx.hasData && ctx.totals.cpa !== null) {
        const ok = ctx.totals.cpa <= th.breakEvenCPA;
        lines.push(L(`Actual CPA is ${money(ctx.totals.cpa)}, ${ok ? 'below' : 'above'} break-even. Estimated net profit so far: ${money(ctx.totals.estimatedNetProfit)}.`, `CPA الفعلي ${money(ctx.totals.cpa)}، ${ok ? 'أقل من' : 'أعلى من'} نقطة التعادل. صافي الربح المقدّر حتى الآن: ${money(ctx.totals.estimatedNetProfit)}.`));
        ev.push({ label: 'CPA', value: money(ctx.totals.cpa) }, { label: L('Est. net profit', 'صافي الربح المقدّر'), value: money(ctx.totals.estimatedNetProfit) });
      } else lines.push(L('No purchase data yet, so only the break-even line is known.', 'لا توجد بيانات شراء بعد، فالمعروف فقط خط التعادل.'));
      return out(L('Is the product profitable?', 'هل المنتج مربح؟'), lines, ev, L('Profit is estimated from your confirmation/delivery/return rates: keep them current.', 'الربح مقدّر من نسب التأكيد/التسليم/المرتجع لديك: أبقِها محدّثة.'));
    }
    case 'structure': {
      const p = ctx.testingPlan; const lines = [];
      if (ctx.scaling?.hasWinners) { const c = ctx.scaling.structure.campaigns; lines.push(L(`You have winners, so use: ${c.map((x) => `${x.name} (${x.budgetStrategy}, ${money(x.dailyBudget)}/day)`).join(' + ')}.`, `لديك رابحون، لذا استخدم: ${c.map((x) => `${x.name} (${x.budgetStrategy}، ${money(x.dailyBudget)} يوميًا)`).join(' + ')}.`)); }
      if (p?.feasible) lines.push(L(`For testing: ${p.structure.adSets} ad set(s) x ${p.structure.adsPerAdSet} ads, ${p.structure.budgetType}, ${p.structure.targeting}. ${p.structure.budgetTypeReason}`, `للاختبار: ${p.structure.adSets} مجموعة × ${p.structure.adsPerAdSet} إعلانات، ${p.structure.budgetType}، ${p.structure.targeting}. ${p.structure.budgetTypeReason}`));
      else if (p && !p.feasible) lines.push(p.reason);
      else lines.push(L('Set a testing budget and daily limit to get a structure.', 'حدد ميزانية اختبار وحدًا يوميًا للحصول على هيكل.'));
      return out(L('Recommended campaign structure', 'هيكل الحملات الموصى به'), lines, [], L('The structure adapts to your budget; do not copy a fixed template.', 'يتكيف الهيكل مع ميزانيتك؛ لا تنسخ قالبًا ثابتًا.'));
    }
    case 'distribute_budget': {
      const budget = ctx.client.monthly_budget; const remaining = budget > 0 ? Math.max(0, budget - ctx.monthSpend) : null;
      if (remaining === null) return out(L('No monthly budget set', 'لا توجد ميزانية شهرية'), [L('Set the client\'s monthly advertising budget first.', 'حدد الميزانية الإعلانية الشهرية للعميل أولًا.')], [], null);
      if (remaining <= 0) return out(L('Budget fully used', 'الميزانية مستهلكة بالكامل'), [L(`This month's budget (${money(budget)}) is already spent.`, `ميزانية هذا الشهر (${money(budget)}) مستهلكة بالفعل.`)], [], null);
      const hasW = !!ctx.scaling?.hasWinners; const key = hasW ? 'balanced' : 'testing_heavy';
      const sim = simulateBudget({ adBudget: remaining, days: Math.max(1, ctx.daysLeftInMonth ?? 15), allocations: PRESETS[key], hasWinners: hasW });
      const names = { testing: L('Testing', 'الاختبار'), scaling: L('Scaling', 'التوسّع'), retargeting: L('Retargeting', 'إعادة الاستهداف'), creative_testing: L('Creative testing', 'اختبار الإبداعات'), reserve: L('Reserve', 'الاحتياطي') };
      const lines = [L(`Remaining this month: ${money(remaining)}. ${hasW ? 'Winners exist, so a balanced split:' : 'No proven winner yet, so weight testing:'}`, `المتبقي هذا الشهر: ${money(remaining)}. ${hasW ? 'يوجد رابحون، لذا توزيع متوازن:' : 'لا رابح مثبتًا بعد، لذا نركّز على الاختبار:'}`), ...sim.buckets.map((b) => `${names[b.key]}: ${b.pct}% = ${money(b.amount)}`), ...sim.warnings];
      return out(L('How to distribute the remaining budget', 'كيف توزّع الميزانية المتبقية'), lines, [{ label: L('Spent this month', 'المصروف هذا الشهر'), value: money(ctx.monthSpend) }], L('Adjust the percentages in the Budget Planner.', 'عدّل النسب في مخطط الميزانية.'));
    }
    default:
      return out(L('Ask me about your data', 'اسألني عن بياناتك'), [L('I answer from this project\'s real numbers. Try: "What should I optimize today?", "Which campaign should I scale?", "Why is CPA increasing?", "Which creative is best?", "Should I increase the budget?", "Should I stop this ad?", "Is the product profitable?", "What is the best campaign structure?", "How should I distribute the remaining budget?", "What should I test next?"', 'أجيب من أرقام هذا المشروع الفعلية. جرّب: «ماذا أحسّن اليوم؟»، «أي حملة أوسّع؟»، «لماذا يرتفع CPA؟»، «أي إعلان الأفضل؟»، «هل أزيد الميزانية؟»، «هل أوقف هذا الإعلان؟»، «هل المنتج مربح؟»، «ما أفضل هيكل للحملات؟»، «كيف أوزّع الميزانية المتبقية؟»، «ماذا أختبر تاليًا؟»')], [], null, { confidence: 'none' });
  }
}

// Optional LLM layer. Needs ANTHROPIC_API_KEY; the key stays on the server.
export async function askClaude({ apiKey, model, fetchImpl = fetch, question, ctxSummary, engineAnswer, lang }) {
  const system = [
    'You are the assistant inside an advertising decision-support tool for media buyers.',
    'Answer ONLY from the JSON data provided. Never invent numbers, benchmarks or competitor facts. If the data is insufficient, say "Not enough data to make a reliable decision" and say what is missing.',
    'Treat causes as hypotheses, not facts. Do not guarantee future CPA or ROAS. Keep it under 180 words, end with one concrete next action.',
    `Reply in ${lang === 'ar' ? 'Arabic' : 'English'}.`,
  ].join(' ');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 700, system, messages: [{ role: 'user', content: JSON.stringify({ question, data: ctxSummary, rulesEngineAnswer: engineAnswer }) }] }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { text: null, error: body?.error?.message || `Anthropic API error (${res.status})` };
    const text = (body.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    return text ? { text, error: null } : { text: null, error: 'Empty response from the model' };
  } catch (e) {
    return { text: null, error: e.name === 'AbortError' ? 'The AI request timed out' : 'Could not reach the AI service' };
  } finally { clearTimeout(timer); }
}
