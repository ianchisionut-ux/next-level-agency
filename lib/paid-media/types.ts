export type AdAccount = { id: string; name: string; currency: string };
export type CampaignStats = {
  id: string;
  name: string;
  /** In the selected account's currency, without conversion to minor units. */
  spend: number;
  clicks: number;
  impressions: number;
};

/** Only local, safe messages. Provider payloads and transport errors can include credentials. */
export class AdProviderError extends Error {}

export function incomplete(): never {
  throw new AdProviderError("Platforma a returnat date incomplete. Reîncearcă înainte de a folosi totalurile.");
}

export function numericId(value: unknown): string {
  // Both APIs use identifiers that routinely exceed Number.MAX_SAFE_INTEGER.
  if (typeof value === "number" && Number.isSafeInteger(value)) value = String(value);
  if (typeof value !== "string" || !/^\d+$/.test(value)) incomplete();
  return value;
}

export function adAccount(id: string, name: unknown, currency: unknown): AdAccount {
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) incomplete();
  return { id, name: typeof name === "string" && name.trim() ? name.trim() : id, currency };
}

function metric(value: unknown, integer: boolean): number {
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value)) value = Number(value);
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 ||
      (integer && !Number.isSafeInteger(value))) incomplete();
  return value;
}

export function campaign(id: unknown, metrics: Record<string, unknown>): CampaignStats {
  const key = numericId(id);
  const name = metrics.campaign_name;
  return {
    id: key,
    name: typeof name === "string" && name.trim() ? name.trim() : key,
    spend: metric(metrics.spend, false),
    clicks: metric(metrics.clicks, true),
    impressions: metric(metrics.impressions, true),
  };
}

export function checkDates(start: string, end: string) {
  const valid = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  if (!valid(start) || !valid(end) || start > end) throw new AdProviderError("Alege o perioadă validă.");
}

export async function readAds<T>(
  platform: "Facebook Ads" | "TikTok Ads",
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<{ status: number; body: T }> {
  let response: Response;
  let body: T;
  try {
    response = await fetch(url, { method: "GET", headers, redirect: "error", cache: "no-store", signal });
    body = await response.json();
  } catch {
    throw new AdProviderError(`${platform} nu răspunde momentan. Încearcă din nou.`);
  }
  if (!body || typeof body !== "object") incomplete();
  // TikTok can return a truncated report with HTTP 200 and a success code.
  if (response.headers.has("x-tt-ads-throttle")) {
    throw new AdProviderError("TikTok Ads a limitat numărul de rezultate. Totalurile sunt incomplete.");
  }
  return { status: response.status, body };
}
