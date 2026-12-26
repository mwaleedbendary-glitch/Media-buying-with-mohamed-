// Creative library analysis. Pure. Uses only the user's own creative metadata + REAL linked performance.
export const CREATIVE_TYPES = ['ugc', 'product_demo', 'problem_solution', 'testimonial', 'unboxing', 'lifestyle', 'before_after', 'offer_based', 'static_image', 'video_ad', 'founder_led'];

const r2 = (n) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round((n + Number.EPSILON) * 100) / 100);

// rows: creatives with .perf (aggregated ad row or null). thresholds: {targetCPA, breakEvenCPA} | null.
export function analyzeCreatives(creatives, thresholds) {
  const linked = creatives.filter((c) => c.perf && c.perf.spend > 0);
  const enough = (p) => thresholds && p.purchases >= 3 && p.spend >= 3 * thresholds.targetCPA;
  const groupBy = (key) => {
    const g = new Map();
    for (const c of linked) {
      const k = (c[key] ?? '').toString().trim() || null;
      if (!k) continue;
      const e = g.get(k) ?? { value: k, creatives: 0, spend: 0, purchases: 0, revenue: 0 };
      e.creatives += 1; e.spend += c.perf.spend; e.purchases += c.perf.purchases; e.revenue += c.perf.revenue ?? 0;
      g.set(k, e);
    }
    return [...g.values()].map((e) => ({ ...e, spend: r2(e.spend), cpa: e.purchases > 0 ? r2(e.spend / e.purchases) : null, reliable: !!(thresholds && e.purchases >= 3 && e.spend >= 3 * thresholds.targetCPA) }))
      .sort((a, b) => (a.cpa ?? Infinity) - (b.cpa ?? Infinity));
  };
  const patterns = { type: groupBy('type'), angle: groupBy('angle'), hook: groupBy('hook'), funnel_stage: groupBy('funnel_stage'), visual_style: groupBy('visual_style') };
  const insights = [];
  for (const [dim, list] of Object.entries(patterns)) {
    const rel = list.filter((x) => x.reliable && x.cpa !== null);
    if (rel.length >= 2) {
      const best = rel[0]; const worst = rel[rel.length - 1];
      if (worst.cpa > best.cpa * 1.2) insights.push({ dimension: dim, best: best.value, worst: worst.value, bestCpa: best.cpa, worstCpa: worst.cpa, text: `${dim}: "${best.value}" has a lower CPA (${best.cpa}) than "${worst.value}" (${worst.cpa}) on enough data. Treat as a lead to test, not a rule.` });
    }
  }
  const missingLink = creatives.filter((c) => !c.linked_ad_name).length;
  const unmatched = creatives.filter((c) => c.linked_ad_name && !c.perf).map((c) => c.name);
  const winners = linked.filter((c) => enough(c.perf) && c.perf.cpa !== null && c.perf.cpa <= thresholds.targetCPA).map((c) => c.id);
  return {
    totals: { creatives: creatives.length, withPerformance: linked.length, unlinked: missingLink, unmatchedLinks: unmatched },
    patterns, insights, winners,
    reliability: thresholds ? 'A group is "reliable" only with ≥3 purchases and spend ≥ 3× target CPA.' : 'Add a product with economics to judge reliability.',
    note: linked.length < 2 ? 'Not enough linked creatives to detect patterns. Link creatives to ad names that exist in imported performance data.' : null,
  };
}

const FIELDS_EN = { hook: 'Hook', angle: 'Angle', offer: 'Offer', cta: 'CTA' };
// Template-based ideas built from the user's product facts and research notes. Not predictions; they are test hypotheses.
export function generateIdeas({ product, profile = {}, winners = [], lang = 'en' }) {
  const ar = lang === 'ar';
  const name = product?.name ?? (ar ? 'المنتج' : 'the product');
  const pains = [profile.pain_points, profile.problems].flat().filter(Boolean).join(',').split(/[,\n،]/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const benefits = String(profile.benefits ?? product?.notes ?? '').split(/[,\n،]/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const pain = pains[0] ?? (ar ? 'المشكلة الأساسية للعميل' : "the customer's main problem");
  const benefit = benefits[0] ?? (ar ? 'الفائدة الأساسية' : 'the main benefit');
  const ideas = [
    { type: 'problem_solution', hook: ar ? `هل تعاني من ${pain}؟` : `Still dealing with ${pain}?`, angle: ar ? 'مشكلة ← حل' : 'problem → solution', cta: ar ? 'اطلب الآن والدفع عند الاستلام' : 'Order now, pay on delivery',
      first3: ar ? `ابدأ بمشهد المشكلة (${pain}) قبل ظهور المنتج` : `Open on the problem scene (${pain}) before the product appears`, why: ar ? 'الزاوية الأوضح لمنتج يحل مشكلة معروفة' : 'Clearest angle for a product that solves a known problem' },
    { type: 'product_demo', hook: ar ? `شاهد كيف يعمل ${name} في 10 ثوانٍ` : `See how ${name} works in 10 seconds`, angle: ar ? 'عرض عملي' : 'live demo', cta: ar ? 'اعرف المزيد' : 'Learn more',
      first3: ar ? 'أظهر النتيجة النهائية أولًا ثم كيف وصلت إليها' : 'Show the end result first, then how it is achieved', why: ar ? 'يقلل الشك لدى المشتري البارد' : 'Reduces doubt for cold buyers' },
    { type: 'ugc', hook: ar ? `جرّبت ${name} لمدة أسبوع، هذه نتيجتي` : `I tried ${name} for a week — here is what happened`, angle: ar ? 'تجربة شخصية' : 'personal experience', cta: ar ? 'رابط الطلب في التعليق' : 'Order link below',
      first3: ar ? `جملة صادقة عن ${benefit} بوجه واضح` : `A candid line about ${benefit}, face on camera`, why: ar ? 'الإثبات الاجتماعي يرفع الثقة (فرضية للاختبار)' : 'Social proof can raise trust (hypothesis to test)' },
    { type: 'before_after', hook: ar ? 'قبل وبعد: الفرق واضح' : 'Before / after: the difference is clear', angle: ar ? 'تحوّل' : 'transformation', cta: ar ? 'احصل عليه الآن' : 'Get yours now',
      first3: ar ? 'لقطة مقسومة قبل/بعد' : 'Split-screen before/after shot', why: ar ? 'مناسب إذا كانت النتيجة مرئية فعلًا — لا تُبالغ' : 'Only if the result is genuinely visible — do not exaggerate' },
    { type: 'offer_based', hook: ar ? `عرض محدود على ${name}` : `Limited offer on ${name}`, angle: ar ? 'العرض' : 'offer', cta: ar ? 'اطلب قبل انتهاء العرض' : 'Order before the offer ends',
      first3: ar ? 'السعر والعرض في أول ثانيتين' : 'Price and offer in the first two seconds', why: ar ? 'اختبره بعد معرفة الزاوية الأفضل، ولا تُخفّض السعر دون حساب التعادل' : 'Test after you know the best angle; never discount without checking break-even' },
  ];
  const fromWinners = winners.slice(0, 2).map((w) => ({
    type: w.type, hook: ar ? `نسخة جديدة من الخطاف: ${w.hook ?? w.name}` : `New variation of the winning hook: ${w.hook ?? w.name}`, angle: w.angle ?? '', cta: w.cta ?? '',
    first3: ar ? 'غيّر أول 3 ثوانٍ فقط وأبقِ الباقي كما هو' : 'Change only the first 3 seconds, keep the rest', why: ar ? `مبني على إعلان رابح فعلي (${w.name}) لمواجهة الإرهاق` : `Based on an actual winner (${w.name}) to fight fatigue`, basedOn: w.name,
  }));
  return { ideas: [...fromWinners, ...ideas], note: ar ? 'هذه فرضيات اختبار مبنية على قوالب وبيانات منتجك، وليست توقعات أداء.' : 'These are test hypotheses built from templates and your product data, not performance predictions.', usedFields: FIELDS_EN };
}

// Offer suggestions computed from the real economics: only discounts that keep contribution positive at target CPA.
export function suggestOffers({ price, contributionBeforeAds, targetCPA, breakEvenCPA, currency = '' }) {
  if (!(price > 0) || contributionBeforeAds === null || contributionBeforeAds === undefined) return { offers: [], note: 'Add product economics first.' };
  const offers = [];
  for (const pct of [5, 10, 15, 20]) {
    const loss = price * (pct / 100);
    const newBreakEven = contributionBeforeAds - loss; // per order, rough (ignores funnel effects)
    offers.push({ kind: `discount_${pct}`, label: `${pct}% discount`, priceAfter: r2(price - loss), contributionAfter: r2(newBreakEven), safe: newBreakEven > (targetCPA ?? 0), note: newBreakEven > (targetCPA ?? 0) ? `Keeps contribution above the current target CPA (${targetCPA} ${currency}).` : `Contribution would fall to ${r2(newBreakEven)} ${currency}, below the current target CPA: do not use unless conversion rate rises enough.` });
  }
  offers.push({ kind: 'bundle', label: 'Bundle (2 units)', note: 'Raises AOV and spreads the CPA over more revenue. Check that shipping per order stays the same before using it.', safe: null });
  offers.push({ kind: 'free_shipping', label: 'Free shipping', note: 'Only if shipping is already in your price math; otherwise it eats margin.', safe: null });
  return { offers, note: 'Simple per-order arithmetic: it ignores how the offer may change conversion. Validate with a test.' };
}
