// Keys for the operations modules (assistant, alerts, decisions, reports, creatives, research, Meta). Merged into dict in i18n.js.
export const opsEn = {
  nav_alerts: 'Alerts', nav_decisions: 'Decision Log',
  // assistant
  as_title: 'AI Assistant', as_intro: 'Answers come from this project\'s real numbers. Nothing is invented; when data is missing it says so.',
  as_question: 'Your question', as_ask: 'Ask', as_useai: 'Also ask the AI model to rephrase (uses your server API key)', as_noai: 'AI model not configured (set ANTHROPIC_API_KEY on the server)',
  as_confidence: 'Confidence', as_next: 'Next action', as_grounded: 'Computed from your data by the rules engine. Causes are hypotheses, not facts.', as_ai: 'AI explanation',
  q_optimize: 'What should I optimize today?', q_scale: 'Which campaign should I scale?', q_cpa: 'Why is CPA increasing?', q_creative: 'Which creative is best?',
  q_budget: 'Should I increase the budget?', q_stop: 'Should I stop this ad?', q_profit: 'Is the product profitable?', q_structure: 'What is the best campaign structure?',
  q_distribute: 'How should I distribute the remaining budget?', q_test: 'What should I test next?',
  // alerts
  al_title: 'Alerts', al_intro: 'Rule-based alerts computed from your imported data. Thresholds are yours to set.', al_open: 'Open alerts', al_restore: 'Restore dismissed', al_none: 'No open alerts.',
  al_dismiss: 'Dismiss', al_settings: 'Alert thresholds', al_saved: 'Saved',
  al_s_cpa: 'CPA above target by % (0 = any)', al_s_roas: 'ROAS below (blank = break-even)', al_s_spike: 'Spend spike %', al_s_budget: 'Budget used % alert', al_s_det: 'Deterioration %',
  al_s_freq: 'Max frequency', al_s_window: 'Window (days)', al_s_stale: 'Stale data (days)', al_s_minp: 'Min purchases for trend',
  // decisions
  dc_title: 'Decision Log', dc_intro: 'Record decisions and predictions, then compare with what actually happened to learn how far to trust the planning assumptions.', dc_add: 'Log a decision',
  dc_kind: 'Type', dc_what: 'Decision', dc_reco: 'Recommendation / note', dc_metric: 'Metric', dc_pred: 'Predicted value', dc_accuracy: 'Forecast accuracy', dc_noacc: 'No decision has both a prediction and an actual result yet.',
  dc_mae: 'Mean abs. error', dc_bias: 'Bias', dc_hit: 'Within ±20%', dc_log: 'Log', dc_empty: 'No decisions yet. Saving a testing or scaling plan logs one automatically.', dc_actual: 'Actual', dc_err: 'Error',
  dc_hitlabel: 'hit', dc_miss: 'miss', dc_fill: 'Fill actual from imported data', dc_record: 'Record actual',
  dc_k_testing_plan: 'Testing plan', dc_k_creative_tested: 'Creative tested', dc_k_budget_change: 'Budget change', dc_k_scaling_decision: 'Scaling decision', dc_k_optimization: 'Optimization', dc_k_campaign_result: 'Campaign result', dc_k_other: 'Other',
  // reports
  rp_title: 'Reports', rp_intro: 'Build a report from imported data. Print to PDF from your browser, or download CSV / Excel.', rp_kind: 'Period', rp_k_daily: 'Daily', rp_k_weekly: 'Weekly', rp_k_monthly: 'Monthly', rp_k_custom: 'Custom',
  rp_from: 'From', rp_to: 'To', rp_lang: 'Report language', rp_generate: 'Generate report', rp_print: 'Print / Save as PDF', rp_summary: 'Executive summary', rp_campaigns: 'Campaign performance', rp_decision: 'Decision',
  rp_funnel: 'Funnel', rp_problems: 'Problems', rp_reco: 'Recommendations', rp_next: 'Next action plan',
};
export const opsAr = {
  nav_alerts: 'التنبيهات', nav_decisions: 'سجل القرارات',
  as_title: 'المساعد الذكي', as_intro: 'الإجابات من أرقام هذا المشروع الفعلية. لا شيء مختلق، وعند نقص البيانات يخبرك بذلك.',
  as_question: 'سؤالك', as_ask: 'اسأل', as_useai: 'اطلب أيضًا شرحًا من نموذج الذكاء الاصطناعي (يستخدم مفتاح API على الخادم)', as_noai: 'نموذج الذكاء الاصطناعي غير مفعّل (اضبط ANTHROPIC_API_KEY على الخادم)',
  as_confidence: 'مستوى الثقة', as_next: 'الإجراء التالي', as_grounded: 'محسوبة من بياناتك بمحرك القواعد. الأسباب فرضيات وليست حقائق.', as_ai: 'شرح الذكاء الاصطناعي',
  q_optimize: 'ماذا أحسّن اليوم؟', q_scale: 'أي حملة أوسّع؟', q_cpa: 'لماذا يرتفع CPA؟', q_creative: 'ما أفضل إعلان؟',
  q_budget: 'هل أزيد الميزانية؟', q_stop: 'هل أوقف هذا الإعلان؟', q_profit: 'هل المنتج مربح؟', q_structure: 'ما أفضل هيكل للحملات؟',
  q_distribute: 'كيف أوزّع الميزانية المتبقية؟', q_test: 'ماذا أختبر تاليًا؟',
  al_title: 'التنبيهات', al_intro: 'تنبيهات مبنية على قواعد ومحسوبة من بياناتك المستوردة. الحدود تحددها أنت.', al_open: 'التنبيهات المفتوحة', al_restore: 'استعادة المُخفاة', al_none: 'لا توجد تنبيهات مفتوحة.',
  al_dismiss: 'إخفاء', al_settings: 'حدود التنبيه', al_saved: 'تم الحفظ',
  al_s_cpa: 'CPA أعلى من الهدف بنسبة % (0 = أي ارتفاع)', al_s_roas: 'ROAS أقل من (فارغ = نقطة التعادل)', al_s_spike: 'قفزة الإنفاق %', al_s_budget: 'تنبيه استهلاك الميزانية %', al_s_det: 'نسبة التدهور %',
  al_s_freq: 'أقصى تكرار', al_s_window: 'النافذة (أيام)', al_s_stale: 'بيانات قديمة (أيام)', al_s_minp: 'أقل عدد مشتريات للاتجاه',
  dc_title: 'سجل القرارات', dc_intro: 'سجّل القرارات والتوقعات ثم قارنها بما حدث فعلًا لتعرف مدى الاعتماد على افتراضات التخطيط.', dc_add: 'تسجيل قرار',
  dc_kind: 'النوع', dc_what: 'القرار', dc_reco: 'التوصية / ملاحظة', dc_metric: 'المقياس', dc_pred: 'القيمة المتوقعة', dc_accuracy: 'دقة التوقعات', dc_noacc: 'لا يوجد قرار لديه توقع ونتيجة فعلية بعد.',
  dc_mae: 'متوسط الخطأ المطلق', dc_bias: 'الانحياز', dc_hit: 'ضمن ±20%', dc_log: 'السجل', dc_empty: 'لا قرارات بعد. حفظ خطة اختبار أو توسّع يسجّل قرارًا تلقائيًا.', dc_actual: 'الفعلي', dc_err: 'الخطأ',
  dc_hitlabel: 'إصابة', dc_miss: 'خطأ', dc_fill: 'املأ الفعلي من البيانات المستوردة', dc_record: 'سجّل الفعلي',
  dc_k_testing_plan: 'خطة اختبار', dc_k_creative_tested: 'إعلان مُختبر', dc_k_budget_change: 'تغيير ميزانية', dc_k_scaling_decision: 'قرار توسّع', dc_k_optimization: 'تحسين', dc_k_campaign_result: 'نتيجة حملة', dc_k_other: 'أخرى',
  rp_title: 'التقارير', rp_intro: 'أنشئ تقريرًا من البيانات المستوردة. اطبع PDF من المتصفح أو نزّل CSV / Excel.', rp_kind: 'الفترة', rp_k_daily: 'يومي', rp_k_weekly: 'أسبوعي', rp_k_monthly: 'شهري', rp_k_custom: 'مخصص',
  rp_from: 'من', rp_to: 'إلى', rp_lang: 'لغة التقرير', rp_generate: 'إنشاء التقرير', rp_print: 'طباعة / حفظ PDF', rp_summary: 'الملخص التنفيذي', rp_campaigns: 'أداء الحملات', rp_decision: 'القرار',
  rp_funnel: 'القمع', rp_problems: 'المشكلات', rp_reco: 'التوصيات', rp_next: 'خطة الإجراءات التالية',
};
