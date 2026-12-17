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

const noPublisher = "Google AdSense nu a returnat niciun cont de editor. Reconectează-te cu adresa care are acces la contul AdSense al site-ului.";
const noAdsUser = "Această adresă Google nu are acces la niciun cont Google Ads. Cere acces de citire la contul publicitar sau reconectează-te cu altă adresă.";
const overview = "În proiectul Google Cloud care deține clientul OAuth, deschide Google Ads API → Overview";

// Google returns rpc.ErrorInfo, legacy errors[].reason or GoogleAdsFailure.errors[].errorCode.
// Only match known codes. Never expose messages, request IDs, metadata, URLs or token details.
function googleFailure(payload: unknown, status: number, ads: boolean): never {
  const service = ads ? "Google Ads" : "Google AdSense";
  const api = ads ? "Google Ads API" : "AdSense Management API";
  const codes = new Set<unknown>();
  const has = (...values: string[]) => values.some(code => codes.has(code));
  const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";
  for (const item of Array.isArray(payload) ? payload : [payload]) {
    if (!record(item)) continue;
    if (typeof item.error === "string") codes.add(item.error);
    const error = record(item.error) ? item.error : item;
    codes.add(error.status);
    codes.add(error.reason);
    if (status === 200 && typeof error.code === "number") status = error.code;
    for (const detail of [error, ...Array.isArray(error.details) ? error.details : []]) {
      if (!record(detail)) continue;
      codes.add(detail.reason);
      if (!Array.isArray(detail.errors)) continue;
      for (const failure of detail.errors) {
        if (!record(failure)) continue;
        codes.add(failure.reason);
        if (record(failure.errorCode)) Object.values(failure.errorCode).forEach(code => codes.add(code));
      }
    }
  }

  if (has("SERVICE_DISABLED", "accessNotConfigured")) {
    throw new GoogleProjectError(`Activează ${api} în proiectul Google Cloud al clientului OAuth, în „APIs & Services” → „Library”. Așteaptă câteva minute și reîncearcă.`);
  }
  if (has("ACCESS_TOKEN_SCOPE_INSUFFICIENT", "insufficientPermissions", "invalid_scope")) {
    throw new GoogleProjectError(ads
      ? "Lipsește permisiunea Google Ads. Reconectează Google Ads și acordă accesul solicitat pentru conturile publicitare."
      : "Lipsește permisiunea de citire AdSense. Reconectează Google AdSense și acordă accesul la datele de editor.");
  }
  if (has("CONSUMER_INVALID", "CONSUMER_SUSPENDED", "CLOUD_PROJECT_NOT_FOUND", "invalid_client", "unauthorized_client")) {
    throw new GoogleProjectError(`Administratorul trebuie să verifice clientul OAuth al aplicației și starea proiectului Google Cloud pentru ${api}.`);
  }
  if (has("ORG_RESTRICTION_VIOLATION", "orgRestrictionViolated", "SECURITY_POLICY_VIOLATED")) {
    throw new GoogleProjectError(`Cere administratorului organizației să verifice dacă politica Google permite accesul aplicației la ${api}.`);
  }
  if (ads) {
    if (has("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION", "DEVELOPER_TOKEN_NOT_APPROVED")) {
      throw new GoogleProjectError(`Proiectul Google Cloud nu are accesul necesar pentru conturi reale. ${overview} → Upgrade access level și solicită acces Explorer pentru producție.`);
    }
    if (has("MISSING_TOS")) throw new GoogleProjectError(`${overview} și acceptă termenii Google Ads API.`);
    if (has("INCOMPLETE_SIGNUP")) throw new GoogleProjectError(`${overview} și finalizează înscrierea pentru acces la API.`);
    if (has("PROJECT_DISABLED", "SERVICE_ACCESS_DENIED", "DEVELOPER_TOKEN_PROHIBITED", "DEVELOPER_TOKEN_NOT_ON_ALLOWLIST")) {
      throw new GoogleProjectError(`Google nu permite acestui proiect să folosească serviciul cerut. ${overview} și verifică nivelul de acces aprobat.`);
    }
    if (has("CLOUD_PROJECT_NOT_UNDER_ORGANIZATION", "ORGANIZATION_NOT_APPROVED", "ORGANIZATION_NOT_RECOGNIZED")) {
      throw new GoogleProjectError("Verifică împreună cu administratorul dacă proiectul OAuth aparține unei organizații Google Cloud aprobate pentru Google Ads API.");
    }
    if (has("UNSUPPORTED_VERSION", "UNIMPLEMENTED")) {
      throw new GoogleProjectError("Administratorul aplicației trebuie să actualizeze versiunea Google Ads API folosită de integrare.");
    }
    if (has("NOT_ADS_USER", "GOOGLE_ACCOUNT_DELETED")) throw new AdProviderError(noAdsUser);
    if (has("TWO_STEP_VERIFICATION_NOT_ENROLLED", "ADVANCED_PROTECTION_NOT_ENROLLED")) {
      throw new AdProviderError(has("TWO_STEP_VERIFICATION_NOT_ENROLLED")
        ? "Activează verificarea în doi pași pentru contul Google, apoi reconectează Google Ads."
        : "Contul Google Ads solicită Protecție avansată. Activeaz-o în contul Google și reconectează-te.");
    }
    if (has("INVALID_LOGIN_CUSTOMER_ID_SERVING_CUSTOMER_ID_COMBINATION", "LOGIN_CUSTOMER_ID_PARAMETER_MISSING", "INVALID_LOGIN_CUSTOMER_ID")) {
      throw new AdProviderError("Verifică legătura dintre contul de manager Google Ads și contul client, apoi alege din nou contul publicitar.");
    }
    if (has("CANNOT_BE_EXECUTED_BY_MANAGER_ACCOUNT")) {
      throw new AdProviderError("Pentru raport alege un cont client din Google Ads. Contul de manager nu are campanii proprii.");
    }
    if (has("CUSTOMER_NOT_ENABLED", "ACTION_NOT_PERMITTED_FOR_SUSPENDED_ACCOUNT")) {
      throw new AdProviderError("Contul Google Ads este inactiv sau suspendat. Verifică starea sa în Google Ads ori alege un alt cont activ.");
    }
    if (has("CUSTOMER_NOT_FOUND", "CLIENT_CUSTOMER_ID_INVALID", "INVALID_CUSTOMER_ID", "ACCESS_DENIED_FOR_ACCOUNT_TYPE")) {
      throw new AdProviderError("Google Ads nu identifică acest cont publicitar. Alege din nou contul din „Conturi conectate”.");
    }
    if (has("USER_PERMISSION_DENIED", "ACTION_NOT_PERMITTED", "METRIC_ACCESS_DENIED")) {
      throw new AdProviderError("Lipsește accesul la datele Google Ads cerute. Verifică rolul de citire al adresei conectate și legătura contului client cu managerul.");
    }
  } else if (has("ACCOUNT_NOT_FOUND", "NO_ADSENSE_ACCOUNT", "noAdSenseAccount")) {
    throw new AdProviderError(noPublisher);
  }
  if (status === 401 || has("UNAUTHENTICATED", "invalid_grant", "authError", "OAUTH_TOKEN_DISABLED", "OAUTH_TOKEN_EXPIRED",
    "OAUTH_TOKEN_INVALID", "OAUTH_TOKEN_REVOKED", "OAUTH_TOKEN_HEADER_INVALID", "GOOGLE_ACCOUNT_AUTHENTICATION_FAILED")) {
    throw new AdProviderError(`Autorizarea Google nu mai este validă. Reconectează ${service} în „Conturi conectate”.`);
  }
  if (status === 429 || has("RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED", "RATE_LIMIT_EXCEEDED", "dailyLimitExceeded",
    "quotaExceeded", "userRateLimitExceeded", "rateLimitExceeded")) {
    throw new AdProviderError(`Limita ${service} a fost atinsă. Reîncearcă mai târziu.`);
  }
  if (status === 403 || has("PERMISSION_DENIED", "forbidden")) {
    throw new AdProviderError(ads
      ? "Google Ads a refuzat accesul. Verifică drepturile adresei conectate în contul publicitar și nivelul de acces din Google Cloud → Google Ads API → Overview."
      : "Google AdSense a refuzat accesul. Verifică dacă adresa conectată poate deschide contul de editor și rapoartele AdSense pentru site.");
  }
  if (status === 404 || status === 410) {
    throw new AdProviderError(ads
      ? "Verifică disponibilitatea contului și versiunea Google Ads API folosită de aplicație."
      : "Verifică dacă site-ul mai aparține contului de editor și selectează-l din nou în Google AdSense.");
  }
  if (status >= 200 && status < 300) incomplete();
  throw new AdProviderError(service + " nu a putut returna datele. Reîncearcă mai târziu.");
}

// If no login succeeds, prefer a project-wide cause over a single inaccessible customer.
class GoogleProjectError extends AdProviderError {}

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
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) googleFailure(data, response.status, ads);
  if (!data || typeof data !== "object") incomplete();
  return data;
}

async function search(token: string, id: string, query: string, signal: AbortSignal, manager?: string) {
  const batches = await googleRequest<{ results?: GoogleRow[]; error?: unknown }[]>(ADS + "/" + numericId(id) + "/googleAds:searchStream", token, signal, query, manager);
  if (!Array.isArray(batches)) incomplete();
  return batches.flatMap(batch => {
    if (batch?.error) googleFailure(batch, 200, true);
    if (!batch || (batch.results !== undefined && !Array.isArray(batch.results))) incomplete();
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
  if (!roots.length) throw new AdProviderError(noAdsUser);
  let failed: unknown;
  for (let i = 0; i < roots.length; i += 4) {
    const results = await Promise.allSettled(roots.slice(i, i + 4).map(root => customersForLogin(token, root, signal)));
    for (const [offset, result] of results.entries()) {
      if (result.status === "rejected") {
        if (!failed || result.reason instanceof GoogleProjectError) failed = result.reason;
        continue;
      }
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

// The reporting ID is opaque (it can include punctuation). Fall back to the
// official owned-site domain dimension, never to publisher-level totals.
function ownedDomain(value: unknown): value is string {
  return typeof value === "string" && value.length <= 253 && value.includes(".") &&
    value.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

// Site-level binding prevents a shared publisher account from leaking other clients' earnings.
export async function listAdSenseSites(token: string): Promise<AdAccount[]> {
  const signal = AbortSignal.timeout(22000);
  const accounts = await listSensePages<{ name: string; displayName: string }>(token, SENSE, "accounts", signal);
  if (!accounts.length) throw new AdProviderError(noPublisher);
  const choices: AdAccount[] = [];
  for (const account of accounts) {
    if (typeof account?.name !== "string" || !account.name.startsWith("accounts/")) incomplete();
    const id = account.name.replace(/^accounts\//, "");
    if (!/^[\w-]+$/.test(id)) incomplete();
    const sites = await listSensePages<{ reportingDimensionId?: string; domain: string }>(token, SENSE + "/" + id + "/sites", "sites", signal);
    for (const site of sites) {
      if (!site?.domain || typeof site.domain !== "string") continue;
      const dimension = typeof site.reportingDimensionId === "string" && /^[\w.-]+$/.test(site.reportingDimensionId)
        ? site.reportingDimensionId : ownedDomain(site.domain) ? "domain:" + site.domain : null;
      if (dimension) choices.push({ id: id + ":" + dimension, name: site.domain + " · " + (account.displayName || id), currency: "" });
    }
  }
  if (!choices.length) throw new AdProviderError("Contul Google AdSense nu are site-uri disponibile. Verifică domeniul în secțiunea „Site-uri” din AdSense.");
  return choices;
}

export async function getAdSenseReport(token: string, accountId: string, start: string, end: string) {
  checkDates(start, end);
  const parsed = /^([\w-]+):(domain:)?([\w.-]+)$/.exec(accountId);
  if (!parsed || (parsed[2] && !ownedDomain(parsed[3]))) incomplete();
  const [, publisher, byDomain, site] = parsed;
  const dimension = byDomain ? "OWNED_SITE_DOMAIN_NAME" : "OWNED_SITE_ID";
  const url = new URL(SENSE + "/" + publisher + "/reports:generate");
  url.searchParams.set("dateRange", "CUSTOM");
  for (const [key, date] of [["startDate", start], ["endDate", end]]) {
    date.split("-").forEach((value, i) => url.searchParams.set(key + "." + ["year", "month", "day"][i], String(Number(value))));
  }
  url.searchParams.set("filters", dimension + "==" + site);
  url.searchParams.set("dimensions", dimension);
  for (const metric of ["ESTIMATED_EARNINGS", "IMPRESSIONS", "CLICKS"]) url.searchParams.append("metrics", metric);
  type Row = { cells: { value: string }[] };
  const report = await googleRequest<{ headers: { name: string; currencyCode?: string }[]; rows?: Row[]; totalMatchedRows?: string }>(url.href, token, AbortSignal.timeout(20000));
  if (!Array.isArray(report.headers) || (report.rows !== undefined && !Array.isArray(report.rows))) incomplete();
  const rows = report.rows ?? [];
  if (report.totalMatchedRows !== undefined && report.totalMatchedRows !== String(rows.length)) incomplete();
  if (!rows.length) return null;
  // Do not display publisher totals. Require the exact selected site.
  const cells = rows[0]?.cells;
  if (rows.length !== 1 || !Array.isArray(cells) || cells.length !== report.headers.length) incomplete();
  const value = (metric: string) => cells[report.headers.findIndex(h => h?.name === metric)]?.value;
  if (value(dimension) !== site) incomplete();
  const currency = report.headers.find(h => h?.name === "ESTIMATED_EARNINGS")?.currencyCode;
  if (!currency || !/^[A-Z]{3}$/.test(currency)) incomplete();
  return { currency, earnings: amount(value("ESTIMATED_EARNINGS")), impressions: amount(value("IMPRESSIONS"), true), clicks: amount(value("CLICKS"), true) };
}
