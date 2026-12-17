import { NextRequest, NextResponse } from "next/server";
import { exchangeGoogleCode, encodeGoogleBusinessState, googleBusinessCookieOptions, readGoogleBusinessState, GOOGLE_BUSINESS_SCOPES, GOOGLE_BUSINESS_STATE_COOKIE, GOOGLE_BUSINESS_SELECTION_COOKIE } from "@/lib/oauth/google";
import { consumeGoogleBusinessAttempt, deleteGoogleBusinessAttempt, getGoogleBusinessOwnerContext, stageGoogleBusinessSelection } from "@/lib/google-business-oauth-state";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const state = readGoogleBusinessState(req.cookies.get(GOOGLE_BUSINESS_STATE_COOKIE)?.value, req.nextUrl.searchParams.get("state"));
  const target = new URL("/dashboard/accounts", state?.redirectUri ?? req.url);
  let claimed = false;
  try {
    if (!state) throw new Error("Invalid Google OAuth state");
    const owner = await getGoogleBusinessOwnerContext(state.workspaceId);
    if (owner.userId !== state.userId) throw new Error("Wrong OAuth session");
    const code = req.nextUrl.searchParams.get("code");
    if (req.nextUrl.searchParams.has("error") || !code || code.length > 4096) throw new Error("Authorization not completed");
    await consumeGoogleBusinessAttempt(state);
    claimed = true;
    const tokens = await exchangeGoogleCode(code, state);
    if (!tokens.refresh_token || (tokens.scope && !tokens.scope.split(/\s+/).includes(GOOGLE_BUSINESS_SCOPES[0]))) {
      throw new Error("Google did not grant offline Business Profile access");
    }
    const selection = await stageGoogleBusinessSelection(state, { ...tokens, refresh_token: tokens.refresh_token });
    const response = NextResponse.redirect(new URL("/dashboard/accounts/google", state.redirectUri));
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.delete(GOOGLE_BUSINESS_STATE_COOKIE);
    response.cookies.set(GOOGLE_BUSINESS_SELECTION_COOKIE, encodeGoogleBusinessState(selection), googleBusinessCookieOptions);
    return response;
  } catch {
    if (state && claimed) await deleteGoogleBusinessAttempt(state).catch(() => {});
    target.searchParams.set("error", "Conectarea Google Business a expirat, spațiul activ s-a schimbat sau accesul nu a fost confirmat. Reia conectarea și acordă permisiunile solicitate.");
    const response = NextResponse.redirect(target);
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.delete(GOOGLE_BUSINESS_STATE_COOKIE);
    return response;
  }
}
