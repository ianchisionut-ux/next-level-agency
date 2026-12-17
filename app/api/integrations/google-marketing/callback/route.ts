import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { encrypt } from "@/lib/crypto";
import { getGoogleMarketingContext } from "@/lib/google-marketing";
import { exchangeGoogleMarketingCode, GoogleMarketingError, googleMarketingNonceHash, readGoogleMarketingState, GOOGLE_MARKETING_SCOPES, GOOGLE_MARKETING_STATE_COOKIE } from "@/lib/google-marketing-oauth";

export const maxDuration = 60;
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("state")?.startsWith("paid.")) {
    const { handlePaidCallback } = await import("@/lib/paid-media/oauth");
    return handlePaidCallback(req, "google");
  }
  const state = readGoogleMarketingState(req.cookies.get(GOOGLE_MARKETING_STATE_COOKIE)?.value, req.nextUrl.searchParams.get("state"));
  const target = new URL("/dashboard/accounts", state?.redirectUri ?? req.url);
  let success = false;
  try {
    if (!state) throw new GoogleMarketingError("STALE_SELECTION", "Conectarea Google a expirat sau aparține altui spațiu.");
    const context = await getGoogleMarketingContext(state.workspaceId, true);
    if (context.userId !== state.userId) throw new GoogleMarketingError("ACCESS_DENIED", "Conectarea aparține altei sesiuni.");
    const code = req.nextUrl.searchParams.get("code");
    if (req.nextUrl.searchParams.has("error") || !code || code.length > 4096) throw new GoogleMarketingError("ACCESS_DENIED", "Autorizarea Google nu a fost finalizată.");
    const nonceWhere = { workspaceId: context.workspaceId, oauthUserId: context.userId, oauthNonceHash: googleMarketingNonceHash(state.nonce), oauthExpiresAt: { gt: new Date() } };
    const pending = await prisma.workspaceGoogleMarketingConnection.findFirst({ where: nonceWhere, select: { workspaceId: true } });
    if (!pending) throw new GoogleMarketingError("STALE_SELECTION", "Conectarea Google a expirat sau a fost deja folosită.", 409);
    const token = await exchangeGoogleMarketingCode(code, state);
    // Never reuse a previous identity's refresh token during reauthorization.
    if (!token.refresh_token) throw new GoogleMarketingError("TOKEN_EXPIRED", "Reconectează Google și confirmă accesul pentru utilizare offline.");
    const scopes = typeof token.scope === "string" ? token.scope.split(/\s+/).filter(Boolean) : [...GOOGLE_MARKETING_SCOPES];
    if (!GOOGLE_MARKETING_SCOPES.some(scope => scopes.includes(scope))) throw new GoogleMarketingError("ACCESS_DENIED", "Google nu a acordat permisiunile de citire solicitate.");
    await prisma.$transaction(async transaction => {
      const owner = await transaction.workspaceMember.findUnique({ where: { userId_workspaceId: { userId: context.userId, workspaceId: context.workspaceId } }, select: { role: true } });
      if (owner?.role !== "OWNER") throw new GoogleMarketingError("ACCESS_DENIED", "Nu mai ai dreptul să modifici integrarea acestui spațiu.", 403);
      const consumed = await transaction.workspaceGoogleMarketingConnection.updateMany({ where: nonceWhere, data: {
        accessToken: encrypt(token.access_token), refreshToken: encrypt(token.refresh_token!), tokenExpiresAt: new Date(Date.now() + token.expires_in * 1000), scopes,
        ga4PropertyId: null, ga4PropertyName: null, searchConsoleSiteUrl: null,
        connectedByUserId: context.userId, connectedAt: new Date(), revision: { increment: 1 },
        oauthNonceHash: null, oauthUserId: null, oauthExpiresAt: null,
      } });
      if (consumed.count !== 1) throw new GoogleMarketingError("STALE_SELECTION", "Conectarea Google a fost deja folosită. Reia conectarea.", 409);
    });
    success = true;
    target.searchParams.set("googleMarketing", "select");
  } catch (error) {
    target.searchParams.set("googleMarketingError", error instanceof GoogleMarketingError ? error.code : "UNAVAILABLE");
  }
  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "private, no-store");
  if (state || success) response.cookies.delete(GOOGLE_MARKETING_STATE_COOKIE);
  return response;
}
