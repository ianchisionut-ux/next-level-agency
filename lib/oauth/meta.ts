const GRAPH_VERSION = "v25.0";

// Do not pass Meta's untrusted descriptions, codes or trace IDs to the dashboard.
// Facebook sometimes omits both "error" and "state" for a rejected scope.
export function metaConsentError(params: URLSearchParams) {
  const fields = ["error", "error_reason", "error_description", "error_code", "error_message", "error_type"];
  const values = fields.flatMap(key => params.getAll(key));
  if (!values.length) return null;
  const details = values.join(" ");
  if (/\bads_read\b/i.test(details)) return "ads-read";
  if (/\binvalid[ _-]+scopes?\b/i.test(details)) return "invalid-scope";
  if (/\b(?:access_denied|user_denied|user_cancelled|user_canceled)\b/i.test(details)) return "denied";
  return "incomplete";
}

export const META_OAUTH_SCOPES = [
  "pages_manage_posts",
  "pages_read_engagement",
  "pages_show_list",
  "instagram_basic",
  "instagram_content_publish",
  "business_management",
  "read_insights",
  "instagram_manage_insights",
] as const;

export const META_ANALYTICS_SCOPES = [
  "pages_read_engagement",
  "read_insights",
  "instagram_basic",
  "instagram_manage_insights",
] as const;

type MetaErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

function metaError(context: string, status: number, data: MetaErrorPayload) {
  const error = data.error;
  const details = [
    error?.code != null ? `code ${error.code}` : null,
    error?.error_subcode != null ? `subcode ${error.error_subcode}` : null,
    error?.type ?? null,
    error?.fbtrace_id ? `trace ${error.fbtrace_id}` : null,
  ].filter(Boolean);
  return new Error(
    `${context}: ${error?.message || `HTTP ${status}`}${details.length ? ` (${details.join(", ")})` : ""}`
  );
}

export function getMetaAuthUrl(state: string) {
  const params = new URLSearchParams({
    client_id: process.env.META_APP_ID!,
    redirect_uri: process.env.META_REDIRECT_URI!,
    state,
    scope: META_OAUTH_SCOPES.join(","),
    response_type: "code",
    auth_type: "rerequest",
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params}`;
}

export async function exchangeMetaCode(code: string) {
  const params = new URLSearchParams({
    client_id: process.env.META_APP_ID!,
    client_secret: process.env.META_APP_SECRET!,
    redirect_uri: process.env.META_REDIRECT_URI!,
    code,
  });
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?${params}`);
  const data = await res.json();
  if (!res.ok) throw metaError("Schimbul codului OAuth Meta a eșuat", res.status, data);
  return data as { access_token: string; token_type: string; expires_in?: number };
}

// Token-urile short-lived (~1-2h) trebuie schimbate cu unul long-lived (~60 zile)
export async function getLongLivedToken(shortLivedToken: string) {
  const params = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: process.env.META_APP_ID!,
    client_secret: process.env.META_APP_SECRET!,
    fb_exchange_token: shortLivedToken,
  });
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?${params}`);
  const data = await res.json();
  if (!res.ok) throw metaError("Extinderea token-ului Meta a eșuat", res.status, data);
  return data as { access_token: string; expires_in?: number };
}

interface FacebookPage {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: { id: string; username?: string };
}

export async function getManagedPages(userAccessToken: string): Promise<FacebookPage[]> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/accounts`);
  url.searchParams.set("fields", "id,name,access_token,instagram_business_account{id,username}");
  url.searchParams.set("limit", "100");
  const pages: FacebookPage[] = [];
  const readCursors = new Set<string>();

  while (true) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${userAccessToken}` }, cache: "no-store" });
    const data = await res.json();
    if (!res.ok || data.error) throw metaError("Preluarea paginilor Meta a eșuat", res.status, data);
    if (Array.isArray(data.data)) pages.push(...data.data);

    const after = data.paging?.next && data.paging.cursors?.after;
    if (typeof after !== "string" || !after || readCursors.has(after)) return pages;
    readCursors.add(after);
    url.searchParams.set("after", after);
  }
}

export async function inspectMetaToken(accessToken: string) {
  const appAccessToken = `${process.env.META_APP_ID}|${process.env.META_APP_SECRET}`;
  const params = new URLSearchParams({ input_token: accessToken, access_token: appAccessToken });
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/debug_token?${params}`, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  const payload = await res.json();
  if (!res.ok || payload.error) {
    throw metaError("Validarea token-ului Meta a eșuat", res.status, payload);
  }

  const data = payload.data ?? {};
  const scopes: string[] = Array.isArray(data.scopes) ? data.scopes : [];
  // inspectMetaToken este folosit pentru System User Token. Scope-urile de
  // login ale utilizatorului (ex. pages_show_list) nu sunt obligatorii aici.
  const missingScopes = META_ANALYTICS_SCOPES.filter((scope) => !scopes.includes(scope));
  return {
    isValid: Boolean(data.is_valid),
    type: data.type ?? null,
    appIdMatches: !data.app_id || data.app_id === process.env.META_APP_ID,
    expiresAt: data.expires_at ? new Date(data.expires_at * 1000).toISOString() : null,
    scopes,
    missingScopes,
  };
}
