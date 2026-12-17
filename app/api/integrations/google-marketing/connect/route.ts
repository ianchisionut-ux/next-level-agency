import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getGoogleMarketingContext } from "@/lib/google-marketing";
import { createGoogleMarketingState, encodeGoogleMarketingState, googleMarketingAuthUrl, googleMarketingCookieOptions, googleMarketingNonceHash, GOOGLE_MARKETING_STATE_COOKIE } from "@/lib/google-marketing-oauth";
import { googleMarketingFailure } from "../_shared";

export async function GET(req: NextRequest) {
  try {
    const context = await getGoogleMarketingContext(req.nextUrl.searchParams.get("workspaceId") ?? "", true);
    const state = createGoogleMarketingState(context.userId, context.workspaceId);
    const pending = { oauthNonceHash: googleMarketingNonceHash(state.nonce), oauthUserId: context.userId, oauthExpiresAt: new Date(state.expiresAt) };
    await prisma.workspaceGoogleMarketingConnection.upsert({
      where: { workspaceId: context.workspaceId }, create: { workspaceId: context.workspaceId, ...pending }, update: pending,
    });
    const response = NextResponse.redirect(googleMarketingAuthUrl(state));
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.set(GOOGLE_MARKETING_STATE_COOKIE, encodeGoogleMarketingState(state), googleMarketingCookieOptions);
    return response;
  } catch (error) { return googleMarketingFailure(error); }
}
