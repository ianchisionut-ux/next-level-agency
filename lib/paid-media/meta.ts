import "server-only";
import {
  AdProviderError, adAccount, campaign, checkDates, incomplete, numericId, readAds,
  type AdAccount, type CampaignStats,
} from "./types";

type GraphPage = {
  data?: Record<string, unknown>[];
  paging?: { next?: string; cursors?: { after?: string } };
  error?: { code?: number };
};

async function graphRows(token: string, edge: string, params: Record<string, string>) {
  if (!token.trim()) throw new AdProviderError("Reconectează contul Facebook Ads.");
  const url = new URL(`https://graph.facebook.com/v25.0/${edge}`);
  url.search = new URLSearchParams({ ...params, limit: "250" }).toString();
  const rows: Record<string, unknown>[] = [];
  const cursors = new Set<string>();
  const signal = AbortSignal.timeout(15_000);
  while (true) {
    const { status, body } = await readAds<GraphPage>(
      "Facebook Ads", url, { Authorization: `Bearer ${token}` }, signal,
    );
    if (status !== 200 || body.error) {
      const code = body.error?.code;
      if (status === 401 || code === 190) throw new AdProviderError("Reconectează contul Facebook Ads.");
      if (status === 403 || code === 10 || code === 200) {
        throw new AdProviderError("Verifică accesul la contul publicitar și permisiunea de citire a reclamelor Facebook Ads.");
      }
      if (status === 429 || [4, 17, 32, 613, 80000, 80004].includes(code ?? 0)) {
        throw new AdProviderError("Facebook Ads a limitat temporar solicitările. Revino mai târziu.");
      }
      throw new AdProviderError("Nu am putut prelua datele din Facebook Ads. Încearcă din nou.");
    }

    if (!Array.isArray(body.data)) incomplete();
    rows.push(...body.data);
    if (!body.paging?.next) return rows;
    // Keep the fixed Graph host, selected account, scope and dates on every request.
    const after = body.paging.cursors?.after;
    if (typeof after !== "string" || !after || cursors.has(after) || cursors.size >= 99) incomplete();
    cursors.add(after);
    url.searchParams.set("after", after);
  }
}

export async function listMetaAccounts(token: string): Promise<AdAccount[]> {
  const accounts = new Map<string, AdAccount>();
  for (const row of await graphRows(token, "me/adaccounts", { fields: "account_id,name,currency" })) {
    const id = numericId(row?.account_id);
    accounts.set(id, adAccount(id, row.name, row.currency));
  }
  return [...accounts.values()];
}

export async function getMetaReport(
  token: string, accountId: string, startDate: string, endDate: string,
): Promise<CampaignStats[]> {
  checkDates(startDate, endDate);
  const rows = await graphRows(token, `act_${numericId(accountId)}/insights`, {
    fields: "account_id,campaign_id,campaign_name,spend,impressions,clicks",
    level: "campaign",
    time_range: JSON.stringify({ since: startDate, until: endDate }),
  });
  const campaigns = new Map<string, CampaignStats>();
  for (const row of rows) {
    if (numericId(row?.account_id) !== accountId) incomplete();
    const stats = campaign(row.campaign_id, row);
    if (campaigns.has(stats.id)) incomplete();
    campaigns.set(stats.id, stats);
  }
  return [...campaigns.values()];
}
