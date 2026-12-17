import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace, getCurrentUser, isSuperAdmin } from "@/lib/session";
import { getManagedPages, inspectMetaToken, META_ANALYTICS_SCOPES } from "@/lib/oauth/meta";
import { META_SELECTION_COOKIE, readMetaSelectionCookie } from "@/lib/meta-oauth-context";
import { encrypt } from "@/lib/crypto";
import { collectAudienceDemographics, collectInsights, collectPageInsights } from "@/lib/insights-collector";

export const maxDuration = 60;

type MetaSource = "oauth" | "portfolio";
type MetaPlatform = "FACEBOOK" | "INSTAGRAM";
type MetaAccount = {
  key: string;
  platform: MetaPlatform;
  externalId: string;
  name: string;
  pageToken: string;
};

class SelectionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function accountKey(platform: MetaPlatform, externalId: string) {
  return `${platform}:${externalId}`;
}

async function getOwner(workspaceId: string) {
  const [user, workspace] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user) throw new SelectionError("Autentifică-te din nou pentru a conecta Meta.", 401);
  if (workspace?.id !== workspaceId) {
    throw new SelectionError("Spațiul activ s-a schimbat. Deschide din nou lista de conturi.", 403);
  }

  const member = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.userId, workspaceId } },
    select: { role: true },
  });
  if (member?.role !== "OWNER") {
    throw new SelectionError("Doar proprietarul spațiului poate conecta conturi Meta.", 403);
  }
  return user.userId;
}

async function discoverAccounts(req: NextRequest, workspaceId: string, source: MetaSource, userId: string) {
  let accessToken: string;
  let tokenExpiresAt: Date | null = null;
  if (source === "oauth") {
    const selection = readMetaSelectionCookie(req.cookies.get(META_SELECTION_COOKIE)?.value);
    if (!selection || selection.userId !== userId || selection.workspaceId !== workspaceId) {
      throw new SelectionError("Sesiunea de conectare Meta a expirat sau aparține altui spațiu. Reconectează contul.", 403);
    }
    accessToken = selection.accessToken;
    tokenExpiresAt = selection.tokenExpiresAt ? new Date(selection.tokenExpiresAt) : null;
  } else {
    if (!(await isSuperAdmin(userId))) {
      throw new SelectionError("Accesul la Business Portfolio al agenției este rezervat administratorului agenției.", 403);
    }
    const token = process.env.META_SYSTEM_USER_TOKEN;
    if (!token) throw new SelectionError("Conectarea prin Business Portfolio nu este configurată.", 422);

    const diagnostic = await inspectMetaToken(token);
    if (!diagnostic.isValid || !diagnostic.appIdMatches) {
      throw new SelectionError("Tokenul Business Portfolio este invalid sau aparține altei aplicații Meta.", 422);
    }
    const missingScopes = META_ANALYTICS_SCOPES.filter((scope) => !diagnostic.scopes.includes(scope));
    if (missingScopes.length) {
      throw new SelectionError(`Tokenului Business Portfolio îi lipsesc permisiunile pentru statistici: ${missingScopes.join(", ")}.`, 422);
    }
    accessToken = token;
  }

  const pages = await getManagedPages(accessToken);
  const accounts = new Map<string, MetaAccount>();
  for (const page of pages) {
    if (!page.id || !page.access_token) continue;
    const facebookKey = accountKey("FACEBOOK", page.id);
    accounts.set(facebookKey, {
      key: facebookKey, platform: "FACEBOOK", externalId: page.id, name: page.name, pageToken: page.access_token,
    });
    const instagram = page.instagram_business_account;
    if (instagram?.id) {
      const instagramKey = accountKey("INSTAGRAM", instagram.id);
      accounts.set(instagramKey, {
        key: instagramKey, platform: "INSTAGRAM", externalId: instagram.id,
        name: instagram.username ? `@${instagram.username}` : `${page.name} · Instagram`,
        pageToken: page.access_token,
      });
    }
  }
  return { accounts, tokenExpiresAt, insightsAccessToken: accessToken };
}

function accountIdentities(accounts: MetaAccount[]) {
  return accounts.map(({ platform, externalId }) => ({ platform, externalId }));
}

function checkedSource(source: unknown): MetaSource {
  if (source !== "oauth" && source !== "portfolio") {
    throw new SelectionError("Alege o sursă de conectare Meta.", 400);
  }
  return source;
}

function failure(error: unknown) {
  if (error instanceof SelectionError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    return NextResponse.json({ error: "Conturile s-au modificat între timp. Reîncarcă selecția și încearcă din nou." }, { status: 409 });
  }
  console.error("Eroare în selecția Meta:", error instanceof Error ? error.name : "necunoscută");
  return NextResponse.json({ error: "Nu am putut citi sau conecta conturile Meta. Încearcă din nou." }, { status: 502 });
}

export async function GET(req: NextRequest) {
  try {
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? "";
    const source = checkedSource(req.nextUrl.searchParams.get("source"));
    const userId = await getOwner(workspaceId);
    const { accounts } = await discoverAccounts(req, workspaceId, source, userId);
    const candidates = [...accounts.values()];
    const connected = candidates.length ? await prisma.connectedAccount.findMany({
      where: { isActive: true, OR: accountIdentities(candidates) },
      select: { workspaceId: true, platform: true, externalId: true },
    }) : [];
    const connectedHere = new Set(connected.filter(row => row.workspaceId === workspaceId).map(row => `${row.platform}:${row.externalId}`));
    const connectedElsewhere = new Set(connected.filter(row => row.workspaceId !== workspaceId).map(row => `${row.platform}:${row.externalId}`));

    return NextResponse.json({
      accounts: candidates.map(({ key, platform, name }) => ({
        key, platform, name, connectedHere: connectedHere.has(key), connectedElsewhere: connectedElsewhere.has(key),
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const workspaceId = body?.workspaceId;
    const accountKeys = body?.accountKeys;
    if (typeof workspaceId !== "string" || !workspaceId || !Array.isArray(accountKeys)
      || accountKeys.length === 0 || accountKeys.length > 100
      || !accountKeys.every((key): key is string => typeof key === "string" && /^(FACEBOOK|INSTAGRAM):[0-9]+$/.test(key))) {
      throw new SelectionError("Selectează explicit conturile pe care vrei să le conectezi la acest spațiu.", 400);
    }
    const source = checkedSource(body.source);
    const userId = await getOwner(workspaceId);
    const { accounts, tokenExpiresAt, insightsAccessToken } = await discoverAccounts(req, workspaceId, source, userId);
    const selected = [...new Set<string>(accountKeys)].map((key) => {
      const account = accounts.get(key);
      if (!account) throw new SelectionError("Un cont selectat nu mai este disponibil prin această conectare Meta.", 422);
      return account;
    });

    await prisma.$transaction(async (transaction) => {
      const member = await transaction.workspaceMember.findUnique({
        where: { userId_workspaceId: { userId, workspaceId } },
        select: { role: true },
      });
      if (member?.role !== "OWNER") throw new SelectionError("Nu mai ai acces să conectezi conturi în acest spațiu.", 403);

      const conflict = await transaction.connectedAccount.findFirst({
        where: { workspaceId: { not: workspaceId }, isActive: true, OR: accountIdentities(selected) },
        select: { id: true },
      });
      if (conflict) {
        throw new SelectionError("Un cont selectat este deja conectat în alt spațiu. Deconectează-l din acel spațiu sau alege alt cont.", 409);
      }

      for (const { platform, externalId, name, pageToken } of selected) {
        const credentials = {
          accountName: name, accessToken: encrypt(pageToken), tokenExpiresAt, isActive: true,
          insightsAccessToken: platform === "INSTAGRAM" ? encrypt(insightsAccessToken) : null,
          insightsTokenExpiresAt: platform === "INSTAGRAM" ? tokenExpiresAt : null,
        };
        await transaction.connectedAccount.upsert({
          where: { workspaceId_platform_externalId: { workspaceId, platform, externalId } },
          update: credentials,
          create: { workspaceId, platform, externalId, ...credentials },
        });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    const [postInsights, pageInsights, demographics] = await Promise.allSettled([
      collectInsights(workspaceId), collectPageInsights(workspaceId), collectAudienceDemographics(workspaceId),
    ]);
    const analyticsIncomplete = [postInsights, pageInsights, demographics].some(result => result.status === "rejected")
      || (pageInsights.status === "fulfilled" && pageInsights.value.errors.length > 0)
      || (demographics.status === "fulfilled" && demographics.value.errors.length > 0);
    const response = NextResponse.json({
      connected: selected.length,
      analytics: {
        postInsights: postInsights.status === "fulfilled" ? { saved: postInsights.value.saved } : undefined,
        pageInsights: pageInsights.status === "fulfilled" ? { saved: pageInsights.value.saved } : undefined,
      },
      analyticsIncomplete,
    });
    if (source === "oauth") response.cookies.delete(META_SELECTION_COOKIE);
    return response;
  } catch (error) {
    return failure(error);
  }
}
