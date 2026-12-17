import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspaceMember, getCurrentUser } from "@/lib/session";
import { encrypt, decrypt } from "@/lib/crypto";
import { googleMarketingRedirectUri, exchangeGoogleMarketingCode } from "@/lib/google-marketing-oauth";
import { exchangeMetaCode, getLongLivedToken, inspectMetaToken, metaConsentError } from "@/lib/oauth/meta";
import { AdProviderError } from "./types";
import { isProvider, type Provider } from "./catalog";

const lifetime = 600;
const hash = (value: string) => createHash("sha256").update(value).digest();
const cookie = (provider: Provider) => "signal_paid_" + provider;
const googleScopes = { google: "https://www.googleapis.com/auth/adwords", adsense: "https://www.googleapis.com/auth/adsense.readonly" };
const socialCallbacks = { meta: "/api/accounts/connect/meta/callback", tiktok: "/api/integrations/paid-media/callback" };
type OAuthAttempt = {
  workspaceId: string; userId: string; provider: Provider; nonce: string; verifier: string; redirectUri: string; expiresAt: number;
};
export const noStore = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export function isPaidMetaCallback(req: NextRequest, organicPending: boolean) {
  const params = req.nextUrl.searchParams;
  const state = params.get("state");
  if (state) return state.startsWith("paid.");
  // With no state the only permitted outcome is an error redirect. The cookie
  // is a routing hint, never a substitute for the nonce in handlePaidCallback.
  return metaConsentError(params) === "ads-read" || (!organicPending && req.cookies.has(cookie("meta")));
}

class MissingAdsRead extends Error {}

export function redirectUri(provider: Provider) {
  if (provider === "google" || provider === "adsense") return googleMarketingRedirectUri();
  const url = new URL(provider === "meta" ? process.env.META_REDIRECT_URI! : process.env.TIKTOK_ADS_REDIRECT_URI!);
  if ((url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) ||
    url.pathname !== socialCallbacks[provider] || url.search || url.hash) throw new Error("Invalid callback");
  return url.href;
}

export function setupHint(provider: Provider) {
  if (provider === "meta" && (!process.env.META_APP_ID || !process.env.META_APP_SECRET)) return "Configurează aplicația Meta și accesul la Marketing API.";
  if (provider === "tiktok" && (!process.env.TIKTOK_ADS_APP_ID || !process.env.TIKTOK_ADS_APP_SECRET || !process.env.TIKTOK_ADS_REDIRECT_URI)) return "Este necesară o aplicație TikTok for Business cu acces la Marketing API. Conectarea pentru postări este separată.";
  try { redirectUri(provider); } catch { return "Verifică datele aplicației și adresa de revenire OAuth pe server."; }
}

function authUrl(attempt: OAuthAttempt) {
  const { provider, nonce: state, redirectUri: redirect_uri } = attempt;
  if (provider === "meta") return "https://www.facebook.com/v25.0/dialog/oauth?" + new URLSearchParams({
    client_id: process.env.META_APP_ID!, state, redirect_uri, scope: "ads_read", response_type: "code", auth_type: "rerequest",
  });
  if (provider === "tiktok") return "https://business-api.tiktok.com/portal/auth?" + new URLSearchParams({
    app_id: process.env.TIKTOK_ADS_APP_ID!, state, redirect_uri,
  });
  return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, state, redirect_uri, scope: googleScopes[provider],
    access_type: "offline", prompt: "consent select_account", include_granted_scopes: "false",
    response_type: "code", code_challenge_method: "S256", code_challenge: hash(attempt.verifier).toString("base64url"),
  });
}

// Returning to existing registered callback URLs does not change organic or GA4/Search Console credentials.
export async function beginConnection(workspaceId: string, userId: string, provider: Provider) {
  const hint = setupHint(provider);
  if (hint) throw new AdProviderError(hint);
  const attempt: OAuthAttempt = {
    workspaceId, userId, provider, redirectUri: redirectUri(provider),
    nonce: "paid." + provider + "." + randomBytes(32).toString("base64url"), verifier: randomBytes(48).toString("base64url"),
    expiresAt: Date.now() + lifetime * 1000,
  };
  const nonce = { nonceHash: hash(attempt.nonce).toString("hex"), nonceExpiry: new Date(attempt.expiresAt), nonceUserId: userId };
  await prisma.workspacePaidMedia.upsert({
    where: { workspaceId_provider: { workspaceId, provider } },
    create: { workspaceId, provider, ...nonce }, update: nonce,
  });
  const result = NextResponse.json({ url: authUrl(attempt), workspaceId }, { headers: noStore });
  result.cookies.set(cookie(provider), encrypt(JSON.stringify(attempt)), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: lifetime,
  });
  return result;
}

async function exchange(attempt: OAuthAttempt, code: string) {
  const provider = attempt.provider;
  if (provider === "google" || provider === "adsense") {
    const data = await exchangeGoogleMarketingCode(code, attempt);
    if (!data.refresh_token || !data.scope?.split(/\s+/).includes(googleScopes[provider])) throw new Error("Scope missing");
    return { accessToken: encrypt(data.access_token), refreshToken: encrypt(data.refresh_token), expiresAt: new Date(Date.now() + data.expires_in * 1000) };
  }
  if (provider === "meta") {
    const short = await exchangeMetaCode(code);
    if (!short.access_token) throw new Error("Invalid code");
    const token = await getLongLivedToken(short.access_token);
    if (!token.access_token) throw new Error("Invalid token");
    const inspection = await inspectMetaToken(token.access_token);
    if (!inspection.isValid || !inspection.appIdMatches) throw new Error("Invalid token");
    if (!inspection.scopes.includes("ads_read")) throw new MissingAdsRead();
    return { accessToken: encrypt(token.access_token), refreshToken: null,
      expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null };
  }
  const res = await fetch("https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(15000), redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app_id: process.env.TIKTOK_ADS_APP_ID, secret: process.env.TIKTOK_ADS_APP_SECRET, auth_code: code }),
  });
  const token = await res.json();
  if (!res.ok || token.code !== 0 || typeof token.data?.access_token !== "string" || !token.data.access_token) throw new Error("Invalid token");
  return { accessToken: encrypt(token.data.access_token), refreshToken: null, expiresAt: null };
}

export async function handlePaidCallback(req: NextRequest, route: "google" | "meta" | "tiktok") {
  const target = new URL("/dashboard/accounts#publicitate", req.url);
  const params = req.nextUrl.searchParams;
  const nonce = params.get("state") ?? "";
  const provider = nonce.split(".")[1];
  const metaError = route === "meta" ? metaConsentError(params) : null;
  let verified = false;
  try {
    if (!isProvider(provider) || (provider === "adsense" ? "google" : provider) !== route) throw new Error("Wrong provider");
    const state = JSON.parse(decrypt(req.cookies.get(cookie(provider))?.value ?? "")) as OAuthAttempt;
    if (state.provider !== provider || state.nonce !== nonce || !(state.expiresAt > Date.now()) ||
        state.redirectUri !== redirectUri(provider) || setupHint(provider)) throw new Error("Invalid state");
    verified = true;
    const user = await getCurrentUser();
    if (!user || user.userId !== state.userId || (await getActiveWorkspaceMember(user.userId, state.workspaceId))?.role !== "OWNER") throw new Error("Wrong owner");
    const code = params.get(provider === "tiktok" ? "auth_code" : "code");
    if (metaError || params.has("error") || !code || code.length > 4096) throw new Error("No code");
    const match = { workspaceId: state.workspaceId, provider, nonceUserId: user.userId,
      nonceHash: hash(nonce).toString("hex"), nonceExpiry: { gt: new Date() } };
    if (!await prisma.workspacePaidMedia.findFirst({ where: match, select: { provider: true } })) throw new Error("Expired");
    const credentials = await exchange(state, code);
    const saved = await prisma.workspacePaidMedia.updateMany({
      where: { ...match, nonceExpiry: { gt: new Date() }, workspace: { members: { some: { userId: user.userId, role: "OWNER" } } } },
      data: { ...credentials, connectedBy: user.userId, nonceUserId: null, nonceHash: null, nonceExpiry: null,
        accountId: null, accountName: null, currency: null, revision: { increment: 1 } },
    });
    if (saved.count !== 1) throw new Error("Already used");
    target.searchParams.set("paidSelect", provider);
  } catch (error) {
    let reason = "1";
    if (route === "meta") {
      if (metaError === "ads-read" || metaError === "invalid-scope" || error instanceof MissingAdsRead) reason = "meta-ads-read";
      else if (metaError === "denied") reason = "meta-denied";
      else if (metaError || !nonce) reason = "meta-incomplete";
    }
    target.searchParams.set("paidError", reason);
  }
  const response = NextResponse.redirect(target);
  for (const [k,v] of Object.entries(noStore)) response.headers.set(k,v);
  if (verified && isProvider(provider)) response.cookies.delete(cookie(provider));
  return response;
}
