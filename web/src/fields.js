const platformOptions = [
  { value: 'meta', label: 'Meta' }, { value: 'tiktok', label: 'TikTok' },
  { value: 'google', label: 'Google' }, { value: 'snapchat', label: 'Snapchat' },
];
const pixelOptions = ['unknown', 'not_installed', 'installed', 'verified'].map((v) => ({ value: v, labelKey: `st_${v}` }));
const trackingOptions = [{ value: 'unknown', labelKey: 'st_unknown' }, { value: 'broken', labelKey: 'tr_broken' },
  { value: 'partial', labelKey: 'tr_partial' }, { value: 'working', labelKey: 'tr_working' }];
const statusOptions = ['planning', 'active', 'paused', 'archived'].map((v) => ({ value: v, labelKey: `s_${v}` }));

export const clientFields = [
  { name: 'name', label: 'f_name', type: 'text', required: true },
  { name: 'brand_name', label: 'f_brand_name', type: 'text' },
  { name: 'industry', label: 'f_industry', type: 'text' },
  { name: 'website', label: 'f_website', type: 'text' },
  { name: 'facebook_page', label: 'f_facebook_page', type: 'text' },
  { name: 'instagram_account', label: 'f_instagram_account', type: 'text' },
  { name: 'tiktok_account', label: 'f_tiktok_account', type: 'text' },
  { name: 'target_country', label: 'f_target_country', type: 'text' },
  { name: 'target_market', label: 'f_target_market', type: 'text' },
  { name: 'currency', label: 'f_currency', type: 'text', required: true },
  { name: 'business_model', label: 'f_business_model', type: 'text' },
  { name: 'monthly_budget', label: 'f_monthly_budget', type: 'number' },
  { name: 'daily_budget_limit', label: 'f_daily_budget_limit', type: 'number' },
  { name: 'platforms', label: 'f_platforms', type: 'multi', options: platformOptions, wide: true },
  { name: 'objectives', label: 'f_objectives', type: 'list', wide: true },
  { name: 'previous_experience', label: 'f_previous_experience', type: 'textarea', wide: true },
];

export const projectFields = [
  { name: 'name', label: 'f_pname', type: 'text', required: true },
  { name: 'status', label: 'status', type: 'select', options: statusOptions },
  { section: 'sectionCampaign', name: 'campaign_platform', label: 'f_campaign_platform', type: 'select', options: platformOptions, clearable: true },
  { section: 'sectionCampaign', name: 'campaign_objective', label: 'f_campaign_objective', type: 'text' },
  { section: 'sectionCampaign', name: 'conversion_event', label: 'f_conversion_event', type: 'text' },
  { section: 'sectionCampaign', name: 'attribution_setting', label: 'f_attribution_setting', type: 'text' },
  { section: 'sectionCampaign', name: 'pixel_status', label: 'f_pixel_status', type: 'select', options: pixelOptions },
  { section: 'sectionCampaign', name: 'capi_status', label: 'f_capi_status', type: 'select', options: pixelOptions },
  { section: 'sectionCampaign', name: 'tracking_status', label: 'f_tracking_status', type: 'select', options: trackingOptions },
  { section: 'sectionCampaign', name: 'start_date', label: 'f_start_date', type: 'date' },
  { section: 'sectionCampaign', name: 'end_date', label: 'f_end_date', type: 'date' },
  { section: 'sectionHistory', name: 'historical_revenue', label: 'f_historical_revenue', type: 'number', clearable: true },
  { section: 'sectionHistory', name: 'historical_ad_spend', label: 'f_historical_ad_spend', type: 'number', clearable: true },
  { section: 'sectionHistory', name: 'previous_cpa', label: 'f_previous_cpa', type: 'number', clearable: true },
  { section: 'sectionHistory', name: 'previous_roas', label: 'f_previous_roas', type: 'number', clearable: true },
  { section: 'sectionHistory', name: 'previous_conversion_rate', label: 'f_previous_conversion_rate', type: 'percent', clearable: true },
];

// Cost + funnel fields, shared by the stored-product editor and the standalone calculator.
export const economicsFields = [
  { section: 'sectionPricing', name: 'price', label: 'f_price', type: 'number', required: true },
  { section: 'sectionPricing', name: 'product_cost', label: 'f_product_cost', type: 'number' },
  { section: 'sectionPricing', name: 'shipping_cost', label: 'f_shipping_cost', type: 'number' },
  { section: 'sectionPricing', name: 'return_shipping_cost', label: 'f_return_shipping_cost', type: 'number', clearable: true },
  { section: 'sectionPricing', name: 'packaging_cost', label: 'f_packaging_cost', type: 'number' },
  { section: 'sectionPricing', name: 'payment_fee_pct', label: 'f_payment_fee_pct', type: 'percent' },
  { section: 'sectionPricing', name: 'payment_fee_fixed', label: 'f_payment_fee_fixed', type: 'number' },
  { section: 'sectionPricing', name: 'other_costs', label: 'f_other_costs', type: 'number' },
  { section: 'sectionPricing', name: 'aov', label: 'f_aov', type: 'number', clearable: true },
  { section: 'sectionFunnel', name: 'confirmation_rate', label: 'f_confirmation_rate', type: 'percent' },
  { section: 'sectionFunnel', name: 'delivery_rate', label: 'f_delivery_rate', type: 'percent' },
  { section: 'sectionFunnel', name: 'return_rate', label: 'f_return_rate', type: 'percent', clearable: true },
  { section: 'sectionFunnel', name: 'returned_product_recovery_rate', label: 'f_returned_product_recovery_rate', type: 'percent' },
  { section: 'sectionFunnel', name: 'desired_margin', label: 'f_desired_margin', type: 'percent' },
];

export const productFields = [
  { section: 'sectionDetails', name: 'name', label: 'f_pr_name', type: 'text', required: true },
  { section: 'sectionDetails', name: 'category', label: 'f_category', type: 'text' },
  { section: 'sectionDetails', name: 'landing_page_url', label: 'f_landing_page_url', type: 'text' },
  { section: 'sectionDetails', name: 'stock', label: 'f_stock', type: 'number', clearable: true },
  { section: 'sectionDetails', name: 'avg_delivered_order_value', label: 'f_avg_delivered_order_value', type: 'number', clearable: true },
  { section: 'sectionDetails', name: 'variations', label: 'f_variations', type: 'list', wide: true },
  { section: 'sectionDetails', name: 'description', label: 'f_description', type: 'textarea', wide: true },
  { section: 'sectionDetails', name: 'image_urls', label: 'f_image_urls', type: 'lines', wide: true },
  ...economicsFields,
];

// Defaults for the calculator (percent fields are entered as %, converted by the Form).
export const calculatorDefaults = {
  price: null, product_cost: 0, shipping_cost: 0, packaging_cost: 0, payment_fee_pct: 0, payment_fee_fixed: 0,
  other_costs: 0, confirmation_rate: 1, delivery_rate: 1, returned_product_recovery_rate: 1, desired_margin: 0,
};
