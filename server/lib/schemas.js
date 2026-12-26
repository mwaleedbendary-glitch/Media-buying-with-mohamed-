import { z } from 'zod';

const text = (max = 500) => z.string().trim().max(max).nullish();
const money = z.number().min(0).max(1e12);
const rate = z.number().min(0).max(1);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullish();
const PLATFORMS = ['meta', 'tiktok', 'google', 'snapchat'];
const STATUS3 = ['unknown', 'not_installed', 'installed', 'verified'];

export const registerSchema = z.object({
  email: z.string().trim().email().max(200),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});
export const loginSchema = z.object({ email: z.string().trim().email(), password: z.string().min(1) });
export const prefsSchema = z.object({
  locale: z.enum(['en', 'ar']).optional(),
  theme: z.enum(['light', 'dark']).optional(),
});

const clientShape = {
  name: z.string().trim().min(1, 'Client name is required').max(200),
  brand_name: text(200),
  industry: text(200),
  website: text(300),
  facebook_page: text(300),
  instagram_account: text(300),
  tiktok_account: text(300),
  target_country: text(100),
  target_market: text(300),
  currency: z.string().trim().length(3, 'Use a 3-letter currency code').transform((s) => s.toUpperCase()),
  business_model: text(200),
  platforms: z.array(z.enum(PLATFORMS)).max(4),
  monthly_budget: money,
  daily_budget_limit: money,
  objectives: z.array(z.string().trim().min(1).max(100)).max(20),
  previous_experience: text(5000),
};
export const clientCreateSchema = z.object({
  ...clientShape,
  currency: clientShape.currency.default('USD'),
  platforms: clientShape.platforms.default([]),
  monthly_budget: money.default(0),
  daily_budget_limit: money.default(0),
  objectives: clientShape.objectives.default([]),
});
export const clientUpdateSchema = z.object(clientShape).partial();

const projectShape = {
  client_id: z.number().int().positive(),
  name: z.string().trim().min(1, 'Project name is required').max(200),
  status: z.enum(['planning', 'active', 'paused', 'archived']),
  campaign_platform: z.enum(PLATFORMS).nullish(),
  campaign_objective: text(100),
  conversion_event: text(100),
  attribution_setting: text(100),
  pixel_status: z.enum(STATUS3),
  capi_status: z.enum(STATUS3),
  tracking_status: z.enum(['unknown', 'broken', 'partial', 'working']),
  start_date: date,
  end_date: date,
  historical_revenue: money.nullish(),
  historical_ad_spend: money.nullish(),
  previous_cpa: money.nullish(),
  previous_roas: z.number().min(0).max(1000).nullish(),
  previous_conversion_rate: rate.nullish(),
};
const datesOk = (d) => !d.start_date || !d.end_date || d.end_date >= d.start_date;
const datesMsg = { message: 'End date must be on or after start date', path: ['end_date'] };
export const projectCreateSchema = z.object({
  ...projectShape,
  status: projectShape.status.default('active'),
  pixel_status: projectShape.pixel_status.default('unknown'),
  capi_status: projectShape.capi_status.default('unknown'),
  tracking_status: projectShape.tracking_status.default('unknown'),
}).refine(datesOk, datesMsg);
export const projectUpdateSchema = z.object(projectShape).omit({ client_id: true }).partial().refine(datesOk, datesMsg);

const productShape = {
  name: z.string().trim().min(1, 'Product name is required').max(200),
  category: text(200),
  description: text(5000),
  image_urls: z.array(z.string().trim().max(1000)).max(20),
  variations: z.array(z.string().trim().min(1).max(200)).max(100),
  landing_page_url: text(1000),
  stock: z.number().int().min(0).nullish(),
  price: z.number().positive('Selling price must be greater than 0').max(1e9),
  product_cost: money,
  shipping_cost: money,
  return_shipping_cost: money.nullish(),
  packaging_cost: money,
  payment_fee_pct: rate,
  payment_fee_fixed: money,
  other_costs: money,
  aov: money.nullish(),
  avg_delivered_order_value: money.nullish(),
  confirmation_rate: rate,
  delivery_rate: rate,
  return_rate: rate.nullish(),
  returned_product_recovery_rate: rate,
  desired_margin: z.number().min(0).max(0.99),
};
const ratesOk = (d) =>
  d.return_rate == null || d.delivery_rate == null || d.delivery_rate + d.return_rate <= 1 + 1e-9;
const ratesMsg = { message: 'Delivery rate + return rate cannot exceed 100%', path: ['return_rate'] };
export const productCreateSchema = z.object({
  ...productShape,
  image_urls: productShape.image_urls.default([]),
  variations: productShape.variations.default([]),
  product_cost: money.default(0),
  shipping_cost: money.default(0),
  packaging_cost: money.default(0),
  payment_fee_pct: rate.default(0),
  payment_fee_fixed: money.default(0),
  other_costs: money.default(0),
  confirmation_rate: rate.default(1),
  delivery_rate: rate.default(1),
  returned_product_recovery_rate: rate.default(1),
  desired_margin: productShape.desired_margin.default(0),
}).refine(ratesOk, ratesMsg);
export const productUpdateSchema = z.object(productShape).partial().refine(ratesOk, ratesMsg);

export const JSON_COLS = {
  clients: ['platforms', 'objectives'],
  products: ['image_urls', 'variations'],
  projects: [],
};

export const testingPlanSchema = z.object({
  testing_budget: z.number().positive().max(1e12).optional(),
  daily_budget_limit: z.number().positive().max(1e12).optional(),
  creative_count: z.number().int().min(1).max(200),
  previous_cpa: z.number().positive().max(1e9).nullish(),
  save: z.boolean().default(false),
});

export const evaluateItemsSchema = z.object({
  items: z.array(z.object({
    name: z.string().trim().max(200).optional(),
    spend: z.number().min(0).max(1e12),
    purchases: z.number().int().min(0).max(1e9),
  })).min(1).max(500),
});
