import { NextRequest, NextResponse } from "next/server";
import {
  getMetaOwnerContext,
  META_CONTEXT_TTL_SECONDS,
  META_OAUTH_STATE_COOKIE,
  META_SELECTION_COOKIE,
  metaCookieOptions,
  readMetaOAuthStateCookie,
  writeMetaContext,
} from "@/lib/meta-oauth-context";
import { exchangeMetaCode, getLongLivedToken, metaConsentError } from "@/lib/oauth/meta";
import { handlePaidCallback, isPaidMetaCallback, noStore } from "@/lib/paid-media/oauth";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const stateContext = readMetaOAuthStateCookie(req.cookies.get(META_OAUTH_STATE_COOKIE)?.value);
  if (isPaidMetaCallback(req, !!stateContext)) return handlePaidCallback(req, "meta");

  const target = new URL("/dashboard/accounts", req.url);
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");
  const oauthError = metaConsentError(req.nextUrl.searchParams);
  if (!state && (oauthError || !code)) {
    // An uncorrelated cancellation must not clear a pending publishing login.
    target.searchParams.set("error", "Autorizarea Meta nu a fost finalizată.");
    return NextResponse.redirect(target, { headers: noStore });
  }

  try {
    const owner = await getMetaOwnerContext();
    if (owner.status === 401) return NextResponse.redirect(new URL("/login", req.url));
    if (owner.status === 403) {
      target.searchParams.set("error", "Doar proprietarul spațiului de lucru poate conecta conturi Meta.");
      return NextResponse.redirect(target);
    }
    if (!stateContext || state !== stateContext.state
      || owner.userId !== stateContext.userId || owner.workspaceId !== stateContext.workspaceId) {
      target.searchParams.set("error", "Conectarea Meta a expirat sau a fost pornită din alt spațiu de lucru. Încearcă din nou.");
      return NextResponse.redirect(target);
    }

    if (oauthError || !code) {
      target.searchParams.set("error", "Autorizarea Meta nu a fost finalizată.");
      const response = NextResponse.redirect(target);
      response.cookies.delete(META_OAUTH_STATE_COOKIE);
      return response;
    }

    const shortLived = await exchangeMetaCode(code);
    const token = await getLongLivedToken(shortLived.access_token);
    if (!token.access_token) throw new Error("Meta nu a returnat un token de acces.");
    const now = Date.now();
    const expiresIn = token.expires_in;
    const tokenExpiresAt = typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0
      ? new Date(now + expiresIn * 1000).toISOString()
      : null;
    const pendingSelection = writeMetaContext({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      expiresAt: now + META_CONTEXT_TTL_SECONDS * 1000,
      accessToken: token.access_token,
      tokenExpiresAt,
    });

    target.searchParams.set("metaSelection", "1");
    const response = NextResponse.redirect(target);
    response.cookies.delete(META_OAUTH_STATE_COOKIE);
    response.cookies.set(META_SELECTION_COOKIE, pendingSelection, metaCookieOptions);
    return response;
  } catch {
    target.searchParams.set("error", "Nu am putut finaliza autorizarea Meta. Încearcă din nou.");
    const response = NextResponse.redirect(target);
    response.cookies.delete(META_OAUTH_STATE_COOKIE);
    return response;
  }
}
