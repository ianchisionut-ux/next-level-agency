import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getGoogleMarketingContext, googleMarketingConnectionSummary, googleMarketingReports } from "@/lib/google-marketing";
import { GoogleMarketingError } from "@/lib/google-marketing-oauth";
import { googleMarketingFailure, privateHeaders } from "../_shared";

export const maxDuration = 60;
export async function GET(req: NextRequest) {
  try {
    const context = await getGoogleMarketingContext(req.nextUrl.searchParams.get("workspaceId") ?? "");
    const connection = await prisma.workspaceGoogleMarketingConnection.findUnique({ where: { workspaceId: context.workspaceId } });
    const summary = googleMarketingConnectionSummary(connection);
    if (!summary.connected || !connection) return NextResponse.json({ workspaceId: context.workspaceId, ...summary }, { headers: privateHeaders });
    const reports = await googleMarketingReports(connection);
    // Do not return an obsolete property after a concurrent selection/disconnect.
    const current = await prisma.workspaceGoogleMarketingConnection.findUnique({ where: { workspaceId: context.workspaceId }, select: { revision: true, accessToken: true } });
    if (current?.revision !== connection.revision || !current.accessToken) throw new GoogleMarketingError("STALE_SELECTION", "Selecția Google s-a schimbat în timpul încărcării. Reîncarcă raportul.", 409);
    return NextResponse.json({ workspaceId: context.workspaceId, ...summary, ...reports }, { headers: privateHeaders });
  } catch (error) { return googleMarketingFailure(error); }
}
