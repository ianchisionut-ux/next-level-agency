import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getMetaOwnerContext,
  META_CONTEXT_TTL_SECONDS,
  META_OAUTH_STATE_COOKIE,
  META_SELECTION_COOKIE,
  metaCookieOptions,
  writeMetaContext,
} from "@/lib/meta-oauth-context";
import { getMetaAuthUrl } from "@/lib/oauth/meta";

export async function GET(req: NextRequest) {
  const target = new URL("/dashboard/accounts", req.url);

  try {
    const owner = await getMetaOwnerContext();
    if (owner.status === 401) return NextResponse.redirect(new URL("/login", req.url));
    if (owner.status === 403) {
      target.searchParams.set("error", "Doar proprietarul spațiului de lucru poate conecta conturi Meta.");
    } else if (!process.env.META_APP_ID || !process.env.META_APP_SECRET || !process.env.META_REDIRECT_URI) {
      target.searchParams.set("error", "Conectarea Facebook și Instagram nu este încă configurată.");
    } else {
      const state = randomBytes(32).toString("base64url");
      const response = NextResponse.redirect(getMetaAuthUrl(state));
      response.cookies.set(META_OAUTH_STATE_COOKIE, writeMetaContext({
        state,
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        expiresAt: Date.now() + META_CONTEXT_TTL_SECONDS * 1000,
      }), metaCookieOptions);
      response.cookies.delete(META_SELECTION_COOKIE);
      return response;
    }
  } catch {
    target.searchParams.set("error", "Nu am putut porni conectarea Meta. Încearcă din nou.");
  }

  return NextResponse.redirect(target);
}
