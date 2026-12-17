import { NextResponse } from "next/server";
import { GoogleMarketingError, googleMarketingPublicError } from "@/lib/google-marketing-oauth";
export const privateHeaders = { "Cache-Control": "private, no-store" };
export function googleMarketingFailure(error: unknown) {
  return NextResponse.json(googleMarketingPublicError(error), { status: error instanceof GoogleMarketingError ? error.status : 502, headers: privateHeaders });
}
