import { NextRequest, NextResponse } from "next/server";
import { connectSelectedGoogleBusinessLocations, deleteGoogleBusinessAttempt, getGoogleBusinessOwnerContext } from "@/lib/google-business-oauth-state";
import { readGoogleBusinessState, GOOGLE_BUSINESS_SELECTION_COOKIE } from "@/lib/oauth/google";

export const maxDuration = 60;
export async function POST(req: NextRequest) {
  const target = new URL("/dashboard/accounts/google", req.url);
  let clearCookie = false;
  try {
    const form = await req.formData();
    const nonce = form.get("state");
    const state = readGoogleBusinessState(req.cookies.get(GOOGLE_BUSINESS_SELECTION_COOKIE)?.value, typeof nonce === "string" ? nonce : null);
    if (!state) throw new Error("Invalid selection state");
    const owner = await getGoogleBusinessOwnerContext(state.workspaceId);
    if (owner.userId !== state.userId) throw new Error("Wrong selection session");
    if (form.get("action") === "cancel") {
      await deleteGoogleBusinessAttempt(state);
      target.pathname = "/dashboard/accounts";
    } else {
      const selected = form.getAll("locations");
      if (selected.some(value => typeof value !== "string")) throw new Error("Invalid locations");
      const count = await connectSelectedGoogleBusinessLocations(state, selected as string[]);
      target.pathname = "/dashboard/accounts";
      target.searchParams.set("connected", String(count));
    }
    clearCookie = true;
  } catch {
    target.searchParams.set("error", "selection");
  }
  const response = NextResponse.redirect(target, { status: 303 });
  response.headers.set("Cache-Control", "private, no-store");
  if (clearCookie) response.cookies.delete(GOOGLE_BUSINESS_SELECTION_COOKIE);
  return response;
}
