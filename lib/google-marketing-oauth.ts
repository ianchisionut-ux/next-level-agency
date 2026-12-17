import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { decrypt, encrypt } from "@/lib/crypto";

export const GOOGLE_MARKETING_STATE_COOKIE = "signal_google_marketing_state";
export const GOOGLE_MARKETING_STATE_TTL = 10 * 60;
export const GOOGLE_MARKETING_SCOPES = [
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/webmasters.readonly",
] as const;
export const googleMarketingCookieOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: GOOGLE_MARKETING_STATE_TTL,
} as const;

export type GoogleMarketingFailureCode = "NOT_CONFIGURED" | "NOT_CONNECTED" | "ACCESS_DENIED" | "API_DISABLED" | "TOKEN_EXPIRED" | "RATE_LIMITED" | "STALE_SELECTION" | "INVALID_SELECTION" | "UNAVAILABLE";
export type GoogleMarketingService = "analyticsadmin.googleapis.com" | "analyticsdata.googleapis.com" | "searchconsole.googleapis.com";
export class GoogleMarketingError extends Error {
  constructor(readonly code: GoogleMarketingFailureCode, message: string, readonly status = 400, readonly service?: GoogleMarketingService) { super(message); }
}
export function googleMarketingPublicError(error: unknown) {
  const known = error instanceof GoogleMarketingError ? error : new GoogleMarketingError("UNAVAILABLE", "Serviciul Google este momentan indisponibil. Încearcă din nou.", 502);
  return {
    code: known.code, error: known.message,
    ...(known.service && known.code === "API_DISABLED" ? { actionUrl: `https://console.cloud.google.com/apis/library/${known.service}`, actionLabel: "Activează API-ul în proiectul Google Cloud" } : {}),
  };
}

export function googleMarketingRedirectUri() {
  const configured = process.env.GOOGLE_MARKETING_REDIRECT_URI;
  const original = process.env.GOOGLE_REDIRECT_URI;
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || (!configured && !original)) {
    throw new GoogleMarketingError("NOT_CONFIGURED", "Conectarea Google Analytics și Search Console nu este încă configurată.", 503);
  }
  const url = configured ? new URL(configured) : new URL("/api/integrations/google-marketing/callback", original!);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
    || url.pathname !== "/api/integrations/google-marketing/callback" || url.search || url.hash) {
    throw new GoogleMarketingError("NOT_CONFIGURED", "Adresa de revenire Google Marketing trebuie configurată în aplicație și în Google Cloud.", 503);
  }
  return url.toString();
}

export type GoogleMarketingOAuthState = { userId: string; workspaceId: string; nonce: string; verifier: string; redirectUri: string; expiresAt: number };
export const googleMarketingNonceHash = (nonce: string) => createHash("sha256").update(nonce).digest("hex");
export function createGoogleMarketingState(userId: string, workspaceId: string): GoogleMarketingOAuthState {
  return { userId, workspaceId, nonce: randomBytes(32).toString("base64url"), verifier: randomBytes(48).toString("base64url"), redirectUri: googleMarketingRedirectUri(), expiresAt: Date.now() + GOOGLE_MARKETING_STATE_TTL * 1000 };
}
export function encodeGoogleMarketingState(state: GoogleMarketingOAuthState) { return encrypt(JSON.stringify(state)); }
export function readGoogleMarketingState(value: string | undefined, nonce: string | null): GoogleMarketingOAuthState | null {
  if (!value || value.length > 3800 || !nonce || !/^[\w-]{43}$/.test(nonce)) return null;
  try {
    const state = JSON.parse(decrypt(value)) as GoogleMarketingOAuthState;
    if (!state || typeof state.userId !== "string" || typeof state.workspaceId !== "string" || typeof state.nonce !== "string"
      || typeof state.verifier !== "string" || !/^[\w-]{64}$/.test(state.verifier) || typeof state.redirectUri !== "string"
      || typeof state.expiresAt !== "number" || !Number.isFinite(state.expiresAt) || state.expiresAt <= Date.now()
      || state.expiresAt > Date.now() + GOOGLE_MARKETING_STATE_TTL * 1000 || state.nonce.length !== nonce.length
      || !timingSafeEqual(Buffer.from(state.nonce), Buffer.from(nonce))) return null;
    if (state.redirectUri !== googleMarketingRedirectUri()) return null;
    return state;
  } catch { return null; }
}
export function googleMarketingAuthUrl(state: GoogleMarketingOAuthState) {
  return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: state.redirectUri, response_type: "code",
    access_type: "offline", prompt: "consent select_account", include_granted_scopes: "false",
    scope: GOOGLE_MARKETING_SCOPES.join(" "), state: state.nonce,
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(state.verifier).digest("base64url"),
  });
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
async function tokenRequest(parameters: Record<string, string>): Promise<TokenResponse> {
  let response: Response;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...parameters }),
    });
  } catch { throw new GoogleMarketingError("UNAVAILABLE", "Google nu răspunde momentan. Încearcă din nou.", 502); }
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.access_token !== "string" || !data.access_token
    || typeof data.expires_in !== "number" || !(data.expires_in > 0)) {
    throw new GoogleMarketingError("TOKEN_EXPIRED", "Autorizarea Google a expirat sau a fost retrasă. Reconectează Google în acest spațiu.", 401);
  }
  return data;
}
export function exchangeGoogleMarketingCode(code: string, state: GoogleMarketingOAuthState) {
  return tokenRequest({ code, code_verifier: state.verifier, redirect_uri: state.redirectUri, grant_type: "authorization_code" });
}
export function refreshGoogleMarketingToken(refreshToken: string) {
  return tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" });
}
