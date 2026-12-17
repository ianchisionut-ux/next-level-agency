import "server-only";
import { adAccount, AdProviderError, checkDates, incomplete, numericId, type AdAccount, type CampaignStats } from "./types";

const ADS = "https://googleads.googleapis.com/v26/customers";
const SENSE = "https://adsense.googleapis.com/v2/accounts";
type Customer = { id: string; manager?: boolean; descriptiveName?: string; currencyCode: string };
type GoogleRow = {
  customer?: Customer & { status: string };
  customerClient?: Customer;
  campaign?: { id: string; name: string };
  metrics?: { costMicros?: string; clicks?: string; impressions?: string };
};

async function googleRequest<T>(url: string, token: string, signal: AbortSignal, query?: string, manager?: string): Promise<T> {
  const ads = url.startsWith(ADS);
  const headers: Record<string, string> = { Authorization: "Bearer " + token };
  // Access now belongs to the OAuth Cloud project: https://developers.google.com/google-ads/api/docs/api-policy/developer-token
  if (ads && manager) headers["login-customer-id"] = numericId(manager);
  if (query) headers["Content-Type"] = "application/json";
  const service = ads ? "Google Ads" : "Google AdSense";
  if (!token.trim()) throw new AdProviderError("Reconectează contul " + service + ".");
  const response = await fetch(url, { method: query ? "POST" : "GET", headers,
    body: query ? JSON.stringify({ query }) : undefined, cache: "no-store", redirect: "error", signal })
    .catch(() => { throw new AdProviderError(service + " nu răspunde momentan. Încearcă din nou."); });
  if (response.status === 401) throw new AdProviderError("Accesul a expirat. Reconectează " + service + ".");
  if (response.status === 403) throw new AdProviderError("Verifică activarea API-ului și drepturile contului " + service + (ads ? ", inclusiv accesul de producție al proiectului Google Cloud." : "."));
  if (response.status === 429) throw new AdProviderError("Limita " + service + " a fost atinsă. Reîncearcă mai târziu.");
  if (!response.ok) throw new AdProviderError(service + " nu a putut returna datele. Verifică accesul contului și reîncearcă.");
  const data = await response.json().catch(() => incomplete());
  if (!data || typeof data !== "object" || data.error) incomplete();
  return data;
}

async function search(token: string, id: string, query: string, signal: AbortSignal, manager?: string) {
  const batches = await googleRequest<{ results?: GoogleRow[]; error?: unknown }[]>(ADS + "/" + numericId(id) + "/googleAds:searchStream", token, signal, query, manager);
  if (!Array.isArray(batches)) incomplete();
  return batches.flatMap(batch => {
    if (!batch || batch.error || (batch.results !== undefined && !Array.isArray(batch.results))) incomplete();
    return batch.results ?? [];
  });
}

// customer_client exists only on managers. Its rows include indirect clients too.
async function customersForLogin(token: string, root: string, signal: AbortSignal): Promise<Customer[]> {
  const rows = await search(token, root,
    "SELECT customer.id, customer.manager, customer.currency_code, customer.descriptive_name, customer.status FROM customer",
    signal);
  const customer = rows[0]?.customer;
  if (!customer || rows.length !== 1 || numericId(customer.id) !== root || !customer.status) incomplete();
  if (customer.status !== "ENABLED") return [];
  if (!customer.manager) return [customer];

  const clients = await search(token, root,
    "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager FROM customer_client WHERE customer_client.status = 'ENABLED' AND customer_client.manager = FALSE",
    signal);
  return clients.map(row => {
    const client = row?.customerClient;
    if (!client || client.manager || numericId(client.id) === root) incomplete();
    return client;
  });
}

// Keep one path per customer, preferring direct access over manager access.
export async function listGoogleAdsAccounts(token: string): Promise<AdAccount[]> {
  const signal = AbortSignal.timeout(25000);
  const data = await googleRequest<{ resourceNames?: string[] }>(ADS + ":listAccessibleCustomers", token, signal);
  const accounts = new Map<string, AdAccount>();
  if (data.resourceNames !== undefined && !Array.isArray(data.resourceNames)) incomplete();
  const roots = (data.resourceNames ?? []).map(name => {
    if (typeof name !== "string" || !/^customers\/\d+$/.test(name)) incomplete();
    return name.slice("customers/".length);
  });
  let failed: unknown;
  for (let i = 0; i < roots.length; i += 4) {
    const results = await Promise.allSettled(roots.slice(i, i + 4).map(root => customersForLogin(token, root, signal)));
    for (const [offset, result] of results.entries()) {
      if (result.status === "rejected") { failed = result.reason; continue; }
      const root = roots[i + offset];
      for (const client of result.value) {
        const id = numericId(client.id);
        if (!accounts.has(id) || id === root) {
          accounts.set(id, adAccount(root + ":" + id, (client.descriptiveName || "Google Ads") + " · " + id, client.currencyCode));
        }
      }
    }
  }
  if (!accounts.size && failed) throw failed;
  return [...accounts.values()];
}

function amount(value: unknown, count = false) {
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value)) incomplete();
  const number = Number(value);
  if (!Number.isFinite(number) || (count && (!Number.isSafeInteger(number) || number < 0))) incomplete();
  return number;
}

export async function getGoogleAdsReport(token: string, accountId: string, start: string, end: string): Promise<CampaignStats[]> {
  checkDates(start, end);
  if (!/^\d+:\d+$/.test(accountId)) incomplete();
  const [manager, id] = accountId.split(":");
  const rows = await search(token, id,
    `SELECT campaign.id, campaign.name, metrics.cost_micros, metrics.clicks, metrics.impressions FROM campaign WHERE segments.date BETWEEN '${start}' AND '${end}' ORDER BY metrics.cost_micros DESC`,
    AbortSignal.timeout(20000), manager === id ? undefined : manager);
  const seen = new Set<string>();
  return rows.map(row => {
    if (!row?.campaign || !row.metrics) incomplete();
    const { campaign, metrics } = row;
    const id = numericId(campaign.id);
    if (seen.has(id)) incomplete();
    seen.add(id);
    return { id, name: campaign.name || id, spend: amount(metrics.costMicros ?? "0", true) / 1e6,
      clicks: amount(metrics.clicks ?? "0", true), impressions: amount(metrics.impressions ?? "0", true) };
  });
}

async function listSensePages<T>(token: string, path: string, field: "accounts" | "sites", signal: AbortSignal) {
  const items: T[] = [];
  const url = new URL(path);
  const visited = new Set<string>();
  while (true) {
    const page = await googleRequest<{ accounts?: T[]; sites?: T[]; nextPageToken?: string }>(url.href, token, signal);
    if (page[field] !== undefined && !Array.isArray(page[field])) incomplete();
    items.push(...(page[field] ?? []));
    if (!page.nextPageToken) return items;
    if (typeof page.nextPageToken !== "string" || visited.has(page.nextPageToken) || visited.size >= 99) incomplete();
    visited.add(page.nextPageToken);
    url.searchParams.set("pageToken", page.nextPageToken);
  }
}

// Site-level binding prevents a shared publisher account from leaking other clients' earnings.
export async function listAdSenseSites(token: string): Promise<AdAccount[]> {
  const signal = AbortSignal.timeout(22000);
  const accounts = await listSensePages<{ name: string; displayName: string }>(token, SENSE, "accounts", signal);
  const choices: AdAccount[] = [];
  for (const account of accounts) {
    if (typeof account?.name !== "string" || !account.name.startsWith("accounts/")) incomplete();
    const id = account.name.replace(/^accounts\//, "");
    if (!/^[\w-]+$/.test(id)) incomplete();
    const sites = await listSensePages<{ reportingDimensionId: string; domain: string }>(token, SENSE + "/" + id + "/sites", "sites", signal);
    for (const site of sites) {
      if (!site?.domain || typeof site.reportingDimensionId !== "string" || !/^[\w.-]+$/.test(site.reportingDimensionId)) incomplete();
      choices.push({ id: id + ":" + site.reportingDimensionId, name: site.domain + " · " + (account.displayName || id), currency: "" });
    }
  }
  return choices;
}

export async function getAdSenseReport(token: string, accountId: string, start: string, end: string) {
  checkDates(start, end);
  if (!/^[\w-]+:[\w.-]+$/.test(accountId)) incomplete();
  const [publisher, site] = accountId.split(":");
  const url = new URL(SENSE + "/" + publisher + "/reports:generate");
  url.searchParams.set("dateRange", "CUSTOM");
  for (const [key, date] of [["startDate", start], ["endDate", end]]) {
    date.split("-").forEach((value, i) => url.searchParams.set(key + "." + ["year", "month", "day"][i], String(Number(value))));
  }
  url.searchParams.set("filters", "OWNED_SITE_ID==" + site);
  url.searchParams.set("dimensions", "OWNED_SITE_ID");
  for (const metric of ["ESTIMATED_EARNINGS", "IMPRESSIONS", "CLICKS"]) url.searchParams.append("metrics", metric);
  type Row = { cells: { value: string }[] };
  const report = await googleRequest<{ headers: { name: string; currencyCode?: string }[]; rows?: Row[]; totalMatchedRows?: string }>(url.href, token, AbortSignal.timeout(20000));
  if (!Array.isArray(report.headers) || (report.rows !== undefined && !Array.isArray(report.rows))) incomplete();
  const rows = report.rows ?? [];
  if (report.totalMatchedRows !== undefined && report.totalMatchedRows !== String(rows.length)) incomplete();
  if (!rows.length) return null;
  // Do not display publisher totals. Require a single site row with the exact selected ID.
  const cells = rows[0]?.cells;
  if (rows.length !== 1 || !Array.isArray(cells) || cells.length !== report.headers.length) incomplete();
  const value = (metric: string) => cells[report.headers.findIndex(h => h?.name === metric)]?.value;
  if (value("OWNED_SITE_ID") !== site) incomplete();
  const currency = report.headers.find(h => h?.name === "ESTIMATED_EARNINGS")?.currencyCode;
  if (!currency || !/^[A-Z]{3}$/.test(currency)) incomplete();
  return { currency, earnings: amount(value("ESTIMATED_EARNINGS")), impressions: amount(value("IMPRESSIONS"), true), clicks: amount(value("CLICKS"), true) };
}
