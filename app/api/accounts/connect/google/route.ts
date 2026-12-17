import { NextRequest, NextResponse } from "next/server";
import { createGoogleBusinessState, encodeGoogleBusinessState, getGoogleAuthUrl, googleBusinessCookieOptions, GOOGLE_BUSINESS_STATE_COOKIE, GOOGLE_BUSINESS_SELECTION_COOKIE } from "@/lib/oauth/google";
import { createGoogleBusinessAttempt, getGoogleBusinessOwnerContext } from "@/lib/google-business-oauth-state";

export async function GET(req: NextRequest) {
  try {
    const owner = await getGoogleBusinessOwnerContext();
    const state = createGoogleBusinessState(owner.userId, owner.workspaceId);
    await createGoogleBusinessAttempt(state);
    const response = NextResponse.redirect(getGoogleAuthUrl(state));
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.set(GOOGLE_BUSINESS_STATE_COOKIE, encodeGoogleBusinessState(state), googleBusinessCookieOptions);
    response.cookies.delete(GOOGLE_BUSINESS_SELECTION_COOKIE);
    return response;
  } catch {
    const redirectBase = new URL("/dashboard/accounts", req.url);
    redirectBase.searchParams.set("error", "Nu am putut porni conectarea Google Business. Verifică spațiul activ și drepturile de proprietar, apoi încearcă din nou.");
    const response = NextResponse.redirect(redirectBase);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
