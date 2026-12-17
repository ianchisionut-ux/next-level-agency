import type { WorkspaceGoogleMarketingConnection } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decrypt, encrypt } from "@/lib/crypto";
import { getActiveWorkspaceMember, getCurrentUser } from "@/lib/session";
import { GoogleMarketingError, googleMarketingPublicError, refreshGoogleMarketingToken, type GoogleMarketingService } from "@/lib/google-marketing-oauth";

export async function getGoogleMarketingContext(expectedWorkspaceId: string, ownerOnly = false) {
  if (!expectedWorkspaceId || expectedWorkspaceId.length > 100) throw new GoogleMarketingError("ACCESS_DENIED", "Alege spațiul de lucru pentru acest client.", 403);
  const user = await getCurrentUser();
  if (!user) throw new GoogleMarketingError("ACCESS_DENIED", "Autentifică-te din nou.", 401);
  const member = await getActiveWorkspaceMember(user.userId, expectedWorkspaceId);
  if (!member || (ownerOnly && member.role !== "OWNER")) {
    throw new GoogleMarketingError("ACCESS_DENIED", ownerOnly ? "Doar proprietarul spațiului activ poate modifica integrarea Google." : "Spațiul activ s-a schimbat. Reîncarcă pagina clientului.", 403);
  }
  return { userId: user.userId, workspaceId: member.workspaceId, role: member.role };
}

export function googleMarketingConnectionSummary(connection: WorkspaceGoogleMarketingConnection | null) {
  return {
    connected: Boolean(connection?.accessToken && connection.refreshToken), revision: connection?.revision ?? 0,
    ga4PropertyId: connection?.ga4PropertyId ?? null, ga4PropertyName: connection?.ga4PropertyName ?? null,
    searchConsoleSiteUrl: connection?.searchConsoleSiteUrl ?? null,
    connectedAt: connection?.connectedAt?.toISOString() ?? null,
  };
}

export async function googleMarketingAccessToken(connection: WorkspaceGoogleMarketingConnection): Promise<string> {
  if (!connection.accessToken || !connection.refreshToken) throw new GoogleMarketingError("NOT_CONNECTED", "Conectează Google pentru acest client din Conturi conectate.", 409);
  if (connection.tokenExpiresAt && connection.tokenExpiresAt.getTime() > Date.now() + 60000) return decrypt(connection.accessToken);
  const refreshed = await refreshGoogleMarketingToken(decrypt(connection.refreshToken));
  const written = await prisma.workspaceGoogleMarketingConnection.updateMany({
    where: { workspaceId: connection.workspaceId, revision: connection.revision, accessToken: connection.accessToken, refreshToken: connection.refreshToken },
    data: { accessToken: encrypt(refreshed.access_token), tokenExpiresAt: new Date(Date.now() + refreshed.expires_in * 1000) },
  });
  if (written.count !== 1) {
    // A concurrent refresh may have won. A disconnect/reconfiguration must never be revived.
    const current = await prisma.workspaceGoogleMarketingConnection.findUnique({ where: { workspaceId: connection.workspaceId } });
    if (!current?.accessToken || current.revision !== connection.revision || current.refreshToken !== connection.refreshToken) {
      throw new GoogleMarketingError("STALE_SELECTION", "Integrarea Google s-a modificat. Reîncarcă pagina.", 409);
    }
    return decrypt(current.accessToken);
  }
  return refreshed.access_token;
}

async function googleJson<T>(service: GoogleMarketingService, url: string, accessToken: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method: body === undefined ? "GET" : "POST", cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${accessToken}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new GoogleMarketingError("UNAVAILABLE", "Datele Google nu sunt disponibile momentan. Încearcă din nou.", 502, service); }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const reasons = [data?.error?.details, data?.error?.errors]
      .flatMap(items => Array.isArray(items) ? items.map(item => item?.reason) : []);
    if (reasons.includes("SERVICE_DISABLED") || reasons.includes("API_DISABLED") || reasons.includes("accessNotConfigured")) {
      throw new GoogleMarketingError("API_DISABLED", "API-ul Google necesar este dezactivat în proiectul aplicației. Activează-l, apoi reîncearcă după câteva minute.", 422, service);
    }
    if (response.status === 401) throw new GoogleMarketingError("TOKEN_EXPIRED", "Permisiunea Google a expirat. Reconectează Google pentru acest client.", 401, service);
    if (response.status === 429 || reasons.some(reason => ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "RATE_LIMIT_EXCEEDED"].includes(reason))) {
      throw new GoogleMarketingError("RATE_LIMITED", "Google a limitat temporar solicitările. Încearcă din nou mai târziu.", 429, service);
    }
    if (response.status === 403) throw new GoogleMarketingError("ACCESS_DENIED", "Contul Google nu are acces la această proprietate sau lipsesc permisiunile de citire. Verifică accesul și reconectează.", 403, service);
    throw new GoogleMarketingError("UNAVAILABLE", "Raportul Google nu a putut fi încărcat. Verifică proprietatea selectată și încearcă din nou.", 502, service);
  }
  if (!data || typeof data !== "object") throw new GoogleMarketingError("UNAVAILABLE", "Google a trimis un răspuns incomplet. Încearcă din nou.", 502, service);
  return data;
}

export type GA4Property = { id: string; name: string; accountName: string };
export async function listGoogleAnalyticsProperties(accessToken: string): Promise<GA4Property[]> {
  const result = new Map<string, GA4Property>();
  let pageToken = "";
  const visited = new Set<string>();
  do {
    if (visited.has(pageToken)) throw new GoogleMarketingError("UNAVAILABLE", "Lista proprietăților Google este incompletă. Reîncearcă.", 502);
    visited.add(pageToken);
    const params = new URLSearchParams({ pageSize: "200", ...(pageToken ? { pageToken } : {}) });
    const data = await googleJson<{ accountSummaries?: { displayName?: string; propertySummaries?: { property?: string; displayName?: string }[] }[]; nextPageToken?: string }>(
      "analyticsadmin.googleapis.com", `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?${params}`, accessToken,
    );
    for (const account of data.accountSummaries ?? []) for (const property of account.propertySummaries ?? []) {
      if (property.property && /^properties\/[0-9]+$/.test(property.property)) result.set(property.property, { id: property.property, name: property.displayName || property.property, accountName: account.displayName || "" });
    }
    pageToken = data.nextPageToken ?? "";
  } while (pageToken && visited.size < 100);
  if (pageToken) throw new GoogleMarketingError("UNAVAILABLE", "Sunt prea multe proprietăți pentru o singură selecție. Încearcă un cont Google cu acces la clientul dorit.", 422);
  return [...result.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export type SearchConsoleSite = { siteUrl: string; permissionLevel: string };
export async function listGoogleSearchConsoleSites(accessToken: string): Promise<SearchConsoleSite[]> {
  const data = await googleJson<{ siteEntry?: SearchConsoleSite[] }>("searchconsole.googleapis.com", "https://www.googleapis.com/webmasters/v3/sites", accessToken);
  return (data.siteEntry ?? []).filter(site => typeof site.siteUrl === "string" && site.permissionLevel !== "siteUnverifiedUser"
    && (site.siteUrl.startsWith("sc-domain:") || /^https?:\/\//.test(site.siteUrl))).sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
}

type GA4Response = { rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[]; metadata?: { timeZone?: string; subjectToThresholding?: boolean; dataLossFromOtherRow?: boolean } };
const metricNames = ["totalUsers", "sessions", "screenPageViews", "keyEvents"] as const;
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && Number.isFinite(Number(value)) ? Number(value) : 0;
export async function googleAnalyticsReport(accessToken: string, property: string, days = 28) {
  if (!/^properties\/[0-9]+$/.test(property)) throw new GoogleMarketingError("INVALID_SELECTION", "Alege o proprietate GA4 validă.");
  const url = `https://analyticsdata.googleapis.com/v1beta/${property}:runReport`;
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: "yesterday" }];
  const [total, pages] = await Promise.all([
    googleJson<GA4Response>("analyticsdata.googleapis.com", url, accessToken, { dateRanges, metrics: metricNames.map(name => ({ name })), limit: "1" }),
    googleJson<GA4Response>("analyticsdata.googleapis.com", url, accessToken, { dateRanges, dimensions: [{ name: "pagePathPlusQueryString" }], metrics: [{ name: "screenPageViews" }, { name: "totalUsers" }], orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }], limit: "10" }),
  ]);
  const values = total.rows?.[0]?.metricValues ?? [];
  return { propertyId: property, period: `Ultimele ${days}${days >= 20 ? " de" : ""} zile încheiate`, timeZone: total.metadata?.timeZone ?? null,
    noData: !total.rows?.length,
    users: number(values[0]?.value), sessions: number(values[1]?.value), pageViews: number(values[2]?.value), keyEvents: number(values[3]?.value),
    thresholding: Boolean(total.metadata?.subjectToThresholding),
    topPages: (pages.rows ?? []).map(row => ({ page: row.dimensionValues?.[0]?.value ?? "", views: number(row.metricValues?.[0]?.value), users: number(row.metricValues?.[1]?.value) })),
  };
}
type SearchRow = { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number };
export function searchConsolePeriod(now = new Date(), days = 28) {
  // Search Console dates use Pacific time, independent of the client's GA4 time zone.
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (name: string) => parts.find(part => part.type === name)!.value;
  const today = new Date(`${get("year")}-${get("month")}-${get("day")}T12:00:00Z`);
  const end = new Date(today.getTime() - 86400000), start = new Date(today.getTime() - days * 86400000);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}
export async function googleSearchConsoleReport(accessToken: string, siteUrl: string, days = 28) {
  const period = searchConsolePeriod(new Date(), days);
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const query = (dimension?: "query" | "page") => googleJson<{ rows?: SearchRow[] }>("searchconsole.googleapis.com", url, accessToken, {
    ...period, type: "web", dataState: "final",
    ...(dimension ? { dimensions: [dimension], rowLimit: dimension === "query" ? 100 : 10 } : {}),
  });
  const [total, queries, pages] = await Promise.all([query(), query("query"), query("page")]);
  const row = total.rows?.[0];
  const map = (r: SearchRow) => ({ key: r.keys?.[0] ?? "", clicks: number(r.clicks), impressions: number(r.impressions), ctr: number(r.ctr), position: number(r.position) });
  return { siteUrl, ...period, timeZone: "America/Los_Angeles", noData: !row,
    clicks: number(row?.clicks), impressions: number(row?.impressions), ctr: number(row?.ctr), position: row ? number(row.position) : null,
    topQueries: (queries.rows ?? []).map(map).filter(r => r.key.trim()), topPages: (pages.rows ?? []).map(map),
  };
}
export async function googleMarketingReports(connection: WorkspaceGoogleMarketingConnection, days = 28) {
  const accessToken = await googleMarketingAccessToken(connection);
  const section = async <T>(selected: string | null, read: (id: string) => Promise<T>) => {
    if (!selected) return { status: "not_selected" as const };
    try { return { status: "ready" as const, data: await read(selected) }; }
    catch (error) { return { status: "error" as const, ...googleMarketingPublicError(error) }; }
  };
  const [ga4, searchConsole] = await Promise.all([
    section(connection.ga4PropertyId, property => googleAnalyticsReport(accessToken, property, days)),
    section(connection.searchConsoleSiteUrl, site => googleSearchConsoleReport(accessToken, site, days)),
  ]);
  return { ga4, searchConsole };
}
