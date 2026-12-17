import "server-only";
import {
  AdProviderError, adAccount, campaign, checkDates, incomplete, numericId, readAds,
  type AdAccount, type CampaignStats,
} from "./types";

type TikTokData<T> = {
  list: T[];
  page_info?: { page: number; total_page: number; total_number?: number };
};
type TikTokResponse<T> = { code?: number; data?: TikTokData<T> };
type Advertiser = { advertiser_id: string; name: string; currency: string };
type ReportItem = { dimensions: { campaign_id: string }; metrics: Record<string, unknown> };

async function tiktok<T>(
  token: string,
  endpoint: "oauth2/advertiser/get" | "advertiser/info" | "report/integrated/get",
  params: Record<string, string>,
  signal: AbortSignal,
): Promise<TikTokData<T>> {
  if (!token.trim()) throw new AdProviderError("Reconectează contul TikTok Ads.");
  const url = new URL(`https://business-api.tiktok.com/open_api/v1.3/${endpoint}/`);
  url.search = new URLSearchParams(params).toString();
  const { status, body } = await readAds<TikTokResponse<T>>("TikTok Ads", url, { "Access-Token": token }, signal);
  if (status !== 200 || body.code !== 0) {
    if (status === 429 || body.code === 40100) {
      throw new AdProviderError("TikTok Ads a limitat temporar solicitările. Revino mai târziu.");
    }
    if (status === 401 || body.code === 40101 || body.code === 40102) {
      throw new AdProviderError("Reconectează contul TikTok Ads.");
    }
    if (status === 403 || body.code === 40001) {
      throw new AdProviderError("Verifică permisiunile de citire pentru contul publicitar și rapoartele TikTok Ads.");
    }
    throw new AdProviderError("Nu am putut prelua datele din TikTok Ads. Încearcă din nou.");
  }
  if (!body.data || !Array.isArray(body.data.list)) incomplete();
  return body.data;
}

async function authorizedIds(token: string, signal: AbortSignal) {
  const app_id = process.env.TIKTOK_ADS_APP_ID?.trim();
  const secret = process.env.TIKTOK_ADS_APP_SECRET?.trim();
  if (!app_id || !secret) throw new AdProviderError("Integrarea TikTok Ads nu este configurată.");
  const { list } = await tiktok<{ advertiser_id: string }>(token, "oauth2/advertiser/get", { app_id, secret }, signal);
  return list.map(row => row?.advertiser_id);
}

/** When available, use IDs returned by TikTok's token exchange, never a browser-provided list. */
export async function listTikTokAccounts(token: string, advertiserIds?: readonly string[]): Promise<AdAccount[]> {
  const signal = AbortSignal.timeout(15_000);
  const ids = [...new Set((advertiserIds ?? await authorizedIds(token, signal)).map(numericId))];
  const accounts = new Map<string, AdAccount>();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const { list } = await tiktok<Advertiser>(token, "advertiser/info", {
      advertiser_ids: JSON.stringify(batch),
      fields: JSON.stringify(["advertiser_id", "name", "currency"]),
    }, signal);
    for (const row of list) {
      const id = numericId(row?.advertiser_id);
      if (!batch.includes(id)) incomplete();
      accounts.set(id, adAccount(id, row.name, row.currency));
    }
  }
  if (accounts.size !== ids.length) incomplete();
  return [...accounts.values()];
}

export async function getTikTokReport(
  token: string, accountId: string, startDate: string, endDate: string,
): Promise<CampaignStats[]> {
  checkDates(startDate, endDate);
  const signal = AbortSignal.timeout(15_000);
  const campaigns = new Map<string, CampaignStats>();
  const params = {
    advertiser_id: numericId(accountId),
    report_type: "BASIC",
    data_level: "AUCTION_CAMPAIGN",
    dimensions: JSON.stringify(["campaign_id"]),
    metrics: JSON.stringify(["campaign_name", "spend", "impressions", "clicks"]),
    // Include historical spend for campaigns that were subsequently deleted.
    filtering: JSON.stringify([{ field_name: "campaign_status", filter_type: "IN", filter_value: JSON.stringify(["STATUS_ALL"]) }]),
    start_date: startDate,
    end_date: endDate,
    page_size: "1000",
  };
  for (let page = 1; page <= 100; page++) {
    const { list, page_info: info } = await tiktok<ReportItem>(token, "report/integrated/get", {
      ...params, page: String(page),
    }, signal);
    if (!info || info.page !== page || !Number.isSafeInteger(info.total_page) ||
        (info.total_page < page && !(info.total_page === 0 && !list.length && page === 1))) incomplete();
    for (const row of list) {
      if (!row?.metrics) incomplete();
      const stats = campaign(row.dimensions?.campaign_id, row.metrics);
      if (campaigns.has(stats.id)) incomplete();
      campaigns.set(stats.id, stats);
    }
    if (page >= info.total_page) {
      if (info.total_number != null && info.total_number !== campaigns.size) incomplete();
      return [...campaigns.values()];
    }
  }
  incomplete();
}
