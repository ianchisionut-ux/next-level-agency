import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { decrypt, encrypt } from "@/lib/crypto";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export const GOOGLE_BUSINESS_SCOPES = [
  "https://www.googleapis.com/auth/business.manage",
  "https://www.googleapis.com/auth/webmasters.readonly",
] as const;
export const GOOGLE_BUSINESS_STATE_COOKIE = "signal_google_business_state";
export const GOOGLE_BUSINESS_SELECTION_COOKIE = "signal_google_business_selection";
export const GOOGLE_BUSINESS_STATE_TTL = 10 * 60;
export const googleBusinessCookieOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: GOOGLE_BUSINESS_STATE_TTL,
} as const;

export function googleBusinessRedirectUri() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REDIRECT_URI) {
    throw new Error("Conectarea Google Business nu este încă configurată.");
  }
  const uri = new URL(process.env.GOOGLE_REDIRECT_URI);
  if ((uri.protocol !== "https:" && !(uri.protocol === "http:" && ["localhost", "127.0.0.1"].includes(uri.hostname)))
    || uri.pathname !== "/api/accounts/connect/google/callback" || uri.search || uri.hash) {
    throw new Error("Adresa de revenire Google Business trebuie configurată în aplicație și Google Cloud.");
  }
  return uri.toString();
}

export type GoogleBusinessOAuthState = { userId: string; workspaceId: string; nonce: string; verifier: string; redirectUri: string; expiresAt: number };
export const googleBusinessNonceHash = (nonce: string) => createHash("sha256").update(nonce).digest("hex");
export function createGoogleBusinessState(userId: string, workspaceId: string): GoogleBusinessOAuthState {
  return { userId, workspaceId, nonce: randomBytes(32).toString("base64url"), verifier: randomBytes(48).toString("base64url"), redirectUri: googleBusinessRedirectUri(), expiresAt: Date.now() + GOOGLE_BUSINESS_STATE_TTL * 1000 };
}
export function encodeGoogleBusinessState(state: GoogleBusinessOAuthState) { return encrypt(JSON.stringify(state)); }
export function readGoogleBusinessState(value: string | undefined, nonce: string | null): GoogleBusinessOAuthState | null {
  if (!value || value.length > 3800 || !nonce || !/^[\w-]{43}$/.test(nonce)) return null;
  try {
    const state = JSON.parse(decrypt(value)) as GoogleBusinessOAuthState;
    if (!state || typeof state.userId !== "string" || !state.userId || state.userId.length > 100
      || typeof state.workspaceId !== "string" || !state.workspaceId || state.workspaceId.length > 100
      || typeof state.nonce !== "string" || !/^[\w-]{43}$/.test(state.nonce)
      || typeof state.verifier !== "string" || !/^[\w-]{64}$/.test(state.verifier)
      || typeof state.expiresAt !== "number" || !Number.isFinite(state.expiresAt)
      || state.expiresAt <= Date.now() || state.expiresAt > Date.now() + GOOGLE_BUSINESS_STATE_TTL * 1000
      || state.redirectUri !== googleBusinessRedirectUri()
      || !timingSafeEqual(Buffer.from(state.nonce), Buffer.from(nonce))) return null;
    return state;
  } catch { return null; }
}
export function readGoogleBusinessSelectionState(value: string | undefined) {
  if (!value || value.length > 3800) return null;
  try { return readGoogleBusinessState(value, JSON.parse(decrypt(value)).nonce); } catch { return null; }
}

export function getGoogleAuthUrl(state: GoogleBusinessOAuthState) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: state.redirectUri,
    response_type: "code",
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "false",
    scope: GOOGLE_BUSINESS_SCOPES.join(" "),
    state: state.nonce,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(state.verifier).digest("base64url"),
  });
  return `${GOOGLE_AUTH_URL}?${params}`;
}

export async function exchangeGoogleCode(code: string, state: GoogleBusinessOAuthState) {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    cache: "no-store", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: state.redirectUri,
      grant_type: "authorization_code",
      code,
      code_verifier: state.verifier,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || typeof data?.access_token !== "string" || !data.access_token
    || typeof data.expires_in !== "number" || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error("Autorizarea Google a expirat sau nu a fost finalizată. Reia conectarea.");
  }
  return data as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
}

export async function refreshGoogleToken(refreshToken: string) {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    cache: "no-store", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || typeof data?.access_token !== "string" || !data.access_token
    || typeof data.expires_in !== "number" || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error("Conexiunea Google a expirat sau a fost retrasă. Reconectează contul.");
  }
  return data as { access_token: string; expires_in: number };
}

interface GBPAccount {
  name: string; // accounts/{accountId}
}
interface GBPLocation {
  name: string; // accounts/{accountId}/locations/{locationId}
  title: string;
}

export async function listBusinessAccounts(accessToken: string): Promise<GBPAccount[]> {
  const accounts: GBPAccount[] = [];
  let pageToken = "";
  const visited = new Set<string>();
  for (let page = 0; page < 100; page++) {
    if (visited.has(pageToken)) throw new Error("Lista conturilor Google Business este incompletă. Reîncearcă.");
    visited.add(pageToken);
    const query = new URLSearchParams({ pageSize: "20", ...(pageToken ? { pageToken } : {}) });
    const res = await fetch(`https://mybusinessaccountmanagement.googleapis.com/v1/accounts?${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error("Nu am putut citi conturile Google Business. Verifică permisiunile și reîncearcă.");
    for (const account of data?.accounts ?? []) if (typeof account.name === "string" && /^accounts\/[^/]+$/.test(account.name)) accounts.push(account);
    pageToken = typeof data?.nextPageToken === "string" ? data.nextPageToken : "";
    if (!pageToken) return accounts;
  }
  throw new Error("Lista conturilor Google Business este prea mare. Folosește un cont cu acces la clientul dorit.");
}

export async function listBusinessLocations(
  accountName: string,
  accessToken: string
): Promise<GBPLocation[]> {
  if (!/^accounts\/[^/]+$/.test(accountName)) throw new Error("Contul Google Business nu este valid.");
  const locations: GBPLocation[] = [];
  let pageToken = "";
  const visited = new Set<string>();
  for (let page = 0; page < 100; page++) {
    if (visited.has(pageToken)) throw new Error("Lista locațiilor Google Business este incompletă. Reîncearcă.");
    visited.add(pageToken);
    const query = new URLSearchParams({ readMask: "name,title", pageSize: "100", ...(pageToken ? { pageToken } : {}) });
    const res = await fetch(`https://mybusinessbusinessinformation.googleapis.com/v1/${accountName}/locations?${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error("Nu am putut citi locațiile Google Business. Verifică permisiunile și reîncearcă.");
    for (const location of data?.locations ?? []) {
      if (typeof location.name !== "string" || !/^locations\/[^/]+$/.test(location.name) || typeof location.title !== "string") continue;
      locations.push({ name: `${accountName}/${location.name}`, title: location.title });
    }
    pageToken = typeof data?.nextPageToken === "string" ? data.nextPageToken : "";
    if (!pageToken) return locations;
  }
  throw new Error("Lista locațiilor Google Business este prea mare. Folosește un cont cu acces la clientul dorit.");
}
