// Meta Marketing API client (Graph API). All network access goes through the injected fetch so it can be tested without simulating Meta.
export const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);
export class MetaError extends Error {
  constructor(message, { code, status, rateLimited = false, authExpired = false } = {}) { super(message); Object.assign(this, { code, status, rateLimited, authExpired }); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createMetaClient({ fetchImpl = fetch, version = 'v21.0', sleepImpl = sleep, maxRetries = 3 } = {}) {
  const root = `https://graph.facebook.com/${version}`;

  async function get(pathOrUrl, params = {}, token) {
    const url = pathOrUrl.startsWith('http') ? new URL(pathOrUrl) : new URL(`${root}${pathOrUrl}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    for (let attempt = 0; ; attempt++) {
      let res; let body;
      try {
        res = await fetchImpl(url.toString(), token ? { headers: { Authorization: `Bearer ${token}` } } : {});
        body = await res.json().catch(() => ({}));
      } catch { throw new MetaError('Could not reach Meta (network error).', { status: 0 }); }
      if (res.ok && !body.error) return body;
      const e = body.error ?? {};
      const rateLimited = RATE_LIMIT_CODES.has(e.code) || (e.code >= 80000 && e.code <= 80014) || res.status === 429;
      if (rateLimited && attempt < maxRetries) { await sleepImpl(1000 * 2 ** attempt); continue; }
      throw new MetaError(e.message || `Meta API error (${res.status})`, { code: e.code, status: res.status, rateLimited, authExpired: e.code === 190 || res.status === 401 });
    }
  }

  async function paged(path, params, token, maxPages = 200) {
    const out = []; let body = await get(path, params, token); let pages = 1;
    for (;;) {
      out.push(...(body.data ?? []));
      if (!body.paging?.next || pages >= maxPages) break;
      body = await get(body.paging.next, {}, token); pages++;
    }
    return out;
  }

  return {
    get, paged,
    oauthUrl: ({ appId, redirectUri, state }) => `https://www.facebook.com/${version}/dialog/oauth?${new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, state, scope: 'ads_read', response_type: 'code' })}`,
    async exchangeCode({ appId, appSecret, redirectUri, code }) {
      const short = await get('/oauth/access_token', { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code });
      const long = await get('/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token });
      return { token: long.access_token, expiresIn: long.expires_in ?? null };
    },
    me: (token) => get('/me', { fields: 'id,name' }, token),
    adAccounts: (token) => paged('/me/adaccounts', { fields: 'id,name,currency,account_status', limit: 100 }, token),
    campaigns: (accountId, token) => paged(`/${accountId}/campaigns`, { fields: 'id,name,effective_status', limit: 200 }, token),
    insights: (accountId, { since, until, campaignIds }, token) => paged(`/${accountId}/insights`, {
      level: 'ad', time_increment: 1, time_range: { since, until }, limit: 500,
      fields: 'campaign_name,adset_name,ad_name,spend,impressions,reach,inline_link_clicks,actions,action_values,date_start',
      ...(campaignIds?.length ? { filtering: [{ field: 'campaign.id', operator: 'IN', value: campaignIds }] } : {}),
    }, token),
  };
}

const PURCHASE_TYPES = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase']; // one source only, to avoid double counting
const pick = (list, types) => { for (const t of types) { const a = (list ?? []).find((x) => x.action_type === t); if (a) return Number(a.value) || 0; } return 0; };

// Map one Graph insights row -> performance row used by importRows.
export function mapInsight(i) {
  return {
    date: i.date_start, campaign: i.campaign_name || '(unnamed)', adset: i.adset_name || '(unnamed)', ad: i.ad_name || '(unnamed)',
    spend: Number(i.spend) || 0, impressions: Number(i.impressions) || 0, reach: Number(i.reach) || 0, clicks: Number(i.inline_link_clicks) || 0,
    lpv: pick(i.actions, ['landing_page_view']), vc: pick(i.actions, ['view_content']), atc: pick(i.actions, ['add_to_cart']),
    ic: pick(i.actions, ['initiate_checkout']), purchases: pick(i.actions, PURCHASE_TYPES), revenue: pick(i.action_values, PURCHASE_TYPES),
  };
}
