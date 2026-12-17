import "server-only";
import type { WorkspacePaidMedia } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspaceMember, getCurrentUser } from "@/lib/session";
import { decrypt, encrypt } from "@/lib/crypto";
import { refreshGoogleMarketingToken } from "@/lib/google-marketing-oauth";
import { listGoogleAdsAccounts, getGoogleAdsReport, listAdSenseSites, getAdSenseReport } from "./google";
import { listMetaAccounts, getMetaReport } from "./meta";
import { listTikTokAccounts, getTikTokReport } from "./tiktok";
import { setupHint } from "./oauth";
import { names, providers, periods, type ConnectionInfo, type Provider, type ProviderResult } from "./catalog";
import { AdProviderError } from "./types";

export class AccessError extends AdProviderError {}
export class ChangedError extends AdProviderError {
  constructor() { super("Conectarea s-a modificat. Reîncarcă pagina înainte de a continua."); }
}
export const publicError = (error: unknown) => error instanceof AdProviderError ? error.message : "Datele nu au putut fi citite. Reîncearcă mai târziu.";

export async function activeClient(workspaceId: string, ownerOnly = false) {
  const user = await getCurrentUser();
  const member = user && workspaceId && typeof workspaceId === "string" && workspaceId.length < 128
    ? await getActiveWorkspaceMember(user.userId, workspaceId) : null;
  if (!member || !user || (ownerOnly && member.role !== "OWNER")) {
    throw new AccessError("Verifică spațiul activ. Doar proprietarul poate modifica integrările.");
  }
  return { workspaceId, userId: user.userId, owner: member.role === "OWNER" };
}
type Context = Awaited<ReturnType<typeof activeClient>>;

export async function connectionInfo(context: Context): Promise<ConnectionInfo[]> {
  const rows = await prisma.workspacePaidMedia.findMany({ where: { workspaceId: context.workspaceId } });
  return providers.map(provider => {
    const row = rows.find(item => item.provider === provider);
    const setup = setupHint(provider);
    return { provider, configured: !setup, connected: !!row?.accessToken, revision: row?.revision ?? 0,
      selected: row?.accountId ?? null, label: row?.accountName ?? null,
      canSelect: !!row?.accessToken && context.owner && row.connectedBy === context.userId,
      setup: context.owner ? setup : undefined };
  });
}

async function tokenFor(row: WorkspacePaidMedia) {
  const reconnect = new AdProviderError("Autorizarea a expirat. Reconectează contul în „Conturi conectate”.");
  if (!row.accessToken) throw reconnect;
  if (!row.expiresAt || row.expiresAt.getTime() > Date.now() + 60000) return decrypt(row.accessToken);
  if (!row.refreshToken || (row.provider !== "google" && row.provider !== "adsense")) throw reconnect;
  const fresh = await refreshGoogleMarketingToken(decrypt(row.refreshToken)).catch(() => { throw reconnect; });
  const result = await prisma.workspacePaidMedia.updateMany({
    where: { workspaceId: row.workspaceId, provider: row.provider, revision: row.revision, accessToken: row.accessToken },
    data: { accessToken: encrypt(fresh.access_token), expiresAt: new Date(Date.now() + fresh.expires_in * 1000) },
  });
  if (!result.count) {
    const changed = await prisma.workspacePaidMedia.findFirst({
      where: { workspaceId: row.workspaceId, provider: row.provider, revision: row.revision, refreshToken: row.refreshToken },
    });
    if (!changed?.accessToken) throw new ChangedError();
    return decrypt(changed.accessToken);
  }
  return fresh.access_token;
}

export async function manageConnection(context: Context, provider: Provider, revision: number, action: "discover" | "select" | "disconnect", selection?: string) {
  if (!context.owner) throw new AccessError("Doar proprietarul poate administra integrările.");
  const { workspaceId, userId } = context;
  const where = { workspaceId, provider, revision, workspace: { members: { some: { userId, role: "OWNER" as const } } } };
  const row = await prisma.workspacePaidMedia.findFirst({ where });
  if (!row?.accessToken) throw new ChangedError();
  const clearAttempts = { nonceHash: null, nonceUserId: null, nonceExpiry: null, revision: { increment: 1 } };
  if (action === "disconnect") {
    const write = await prisma.workspacePaidMedia.updateMany({ where, data: { ...clearAttempts, connectedBy: null,
      accountId: null, accountName: null, currency: null, accessToken: null, refreshToken: null, expiresAt: null } });
    if (!write.count) throw new ChangedError();
    return;
  }
  if (row.connectedBy !== userId) throw new AccessError("Reconectează serviciul cu propriul cont pentru a alege altă sursă.");
  const token = await tokenFor(row);
  const choices = await ({ google: listGoogleAdsAccounts, adsense: listAdSenseSites, meta: listMetaAccounts, tiktok: listTikTokAccounts })[provider](token);
  if (action === "discover") {
    if (!await prisma.workspacePaidMedia.findFirst({ where, select: { revision: true } })) throw new ChangedError();
    return choices;
  }
  const account = choices.find(account => account.id === selection);
  if (!account) throw new AdProviderError("Alege o sursă disponibilă în acest cont.");
  const write = await prisma.workspacePaidMedia.updateMany({ where, data: {
    ...clearAttempts, accountId: account.id, accountName: account.name, currency: account.currency || null,
  } });
  if (!write.count) throw new ChangedError();
}

export function reportingPeriod(days: number, now = new Date()) {
  if (!periods.some(p => p === days)) throw new AdProviderError("Perioada aleasă nu este disponibilă.");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bucharest" }).format(now);
  const earlier = (n: number) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
  return { start: earlier(days), end: earlier(1) };
}

export async function readReports(context: Context, days: number) {
  const { start, end } = reportingPeriod(days);
  const { workspaceId } = context;
  const rows = await prisma.workspacePaidMedia.findMany({ where: { workspaceId } });
  const results = await Promise.all(providers.map(async (provider): Promise<ProviderResult> => {
    const row = rows.find(r => r.provider === provider);
    if (!row?.accessToken || !row.accountId) return { provider, label: null };
    const label = row.accountName;
    try {
      if (setupHint(provider)) throw new AdProviderError("Configurarea " + names[provider] + " este incompletă.");
      const token = await tokenFor(row);
      if (provider === "adsense") return { provider, label, revenue: await getAdSenseReport(token, row.accountId, start, end) };
      if (!row.currency) throw new AdProviderError("Selectează din nou contul pentru a stabili moneda.");
      const campaigns = await ({ google: getGoogleAdsReport, meta: getMetaReport, tiktok: getTikTokReport })[provider](token, row.accountId, start, end);
      return { provider, label, costs: { campaigns, currency: row.currency } };
    } catch (error) { return { provider, label, error: publicError(error) }; }
  }));
  const current = await prisma.workspacePaidMedia.findMany({
    where: { workspaceId, workspace: { members: { some: { userId: context.userId } } } },
    select: { provider: true, revision: true },
  });
  if (current.length !== rows.length || rows.some(r => !current.some(other => other.provider === r.provider && other.revision === r.revision))) throw new ChangedError();
  return { workspaceId, start, end, results };
}
