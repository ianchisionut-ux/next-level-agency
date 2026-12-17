import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getGoogleMarketingContext, googleMarketingAccessToken, googleMarketingConnectionSummary, listGoogleAnalyticsProperties, listGoogleSearchConsoleSites } from "@/lib/google-marketing";
import { GoogleMarketingError, googleMarketingPublicError } from "@/lib/google-marketing-oauth";
import { googleMarketingFailure, privateHeaders } from "../_shared";

export const maxDuration = 60;
export async function GET(req: NextRequest) {
  try {
    const discover = req.nextUrl.searchParams.get("discover") === "1";
    const context = await getGoogleMarketingContext(req.nextUrl.searchParams.get("workspaceId") ?? "", discover);
    const connection = await prisma.workspaceGoogleMarketingConnection.findUnique({ where: { workspaceId: context.workspaceId } });
    const summary = googleMarketingConnectionSummary(connection);
    if (!discover || !summary.connected || !connection) return NextResponse.json({ workspaceId: context.workspaceId, ...summary }, { headers: privateHeaders });
    const accessToken = await googleMarketingAccessToken(connection);
    const [ga4, gsc] = await Promise.allSettled([listGoogleAnalyticsProperties(accessToken), listGoogleSearchConsoleSites(accessToken)]);
    return NextResponse.json({ workspaceId: context.workspaceId, ...summary,
      ga4Properties: ga4.status === "fulfilled" ? ga4.value : [], searchConsoleSites: gsc.status === "fulfilled" ? gsc.value : [],
      discoveryErrors: { ga4: ga4.status === "rejected" ? googleMarketingPublicError(ga4.reason) : null, searchConsole: gsc.status === "rejected" ? googleMarketingPublicError(gsc.reason) : null },
    }, { headers: privateHeaders });
  } catch (error) { return googleMarketingFailure(error); }
}
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.workspaceId !== "string" || !Number.isInteger(body.revision) || body.revision < 0
      || (body.ga4PropertyId !== null && (typeof body.ga4PropertyId !== "string" || !/^properties\/[0-9]+$/.test(body.ga4PropertyId)))
      || (body.searchConsoleSiteUrl !== null && (typeof body.searchConsoleSiteUrl !== "string" || body.searchConsoleSiteUrl.length > 2048))
      || (!body.ga4PropertyId && !body.searchConsoleSiteUrl)) throw new GoogleMarketingError("INVALID_SELECTION", "Alege explicit o proprietate GA4 sau un site Search Console.");
    const context = await getGoogleMarketingContext(body.workspaceId, true);
    const connection = await prisma.workspaceGoogleMarketingConnection.findUnique({ where: { workspaceId: context.workspaceId } });
    if (!connection?.accessToken || !connection.refreshToken) throw new GoogleMarketingError("NOT_CONNECTED", "Conectează mai întâi Google pentru acest spațiu.", 409);
    if (connection.revision !== body.revision) throw new GoogleMarketingError("STALE_SELECTION", "Selecția s-a modificat. Reîncarcă lista înainte de salvare.", 409);
    const accessToken = await googleMarketingAccessToken(connection);
    const [properties, sites] = await Promise.all([
      body.ga4PropertyId ? listGoogleAnalyticsProperties(accessToken) : Promise.resolve([]),
      body.searchConsoleSiteUrl ? listGoogleSearchConsoleSites(accessToken) : Promise.resolve([]),
    ]);
    const property = properties.find(p => p.id === body.ga4PropertyId);
    if ((body.ga4PropertyId && !property) || (body.searchConsoleSiteUrl && !sites.some(site => site.siteUrl === body.searchConsoleSiteUrl))) {
      throw new GoogleMarketingError("INVALID_SELECTION", "O proprietate selectată nu mai este accesibilă acestui cont Google.", 422);
    }
    await prisma.$transaction(async transaction => {
      const owner = await transaction.workspaceMember.findUnique({ where: { userId_workspaceId: { userId: context.userId, workspaceId: context.workspaceId } }, select: { role: true } });
      if (owner?.role !== "OWNER") throw new GoogleMarketingError("ACCESS_DENIED", "Nu mai poți modifica integrarea acestui spațiu.", 403);
      const changed = await transaction.workspaceGoogleMarketingConnection.updateMany({ where: { workspaceId: context.workspaceId, revision: body.revision, refreshToken: { not: null } }, data: {
        ga4PropertyId: property?.id ?? null, ga4PropertyName: property?.name ?? null, searchConsoleSiteUrl: body.searchConsoleSiteUrl, revision: { increment: 1 },
      } });
      if (changed.count !== 1) throw new GoogleMarketingError("STALE_SELECTION", "Integrarea s-a modificat între timp. Reîncarcă lista.", 409);
    });
    return NextResponse.json({ workspaceId: context.workspaceId, saved: true }, { headers: privateHeaders });
  } catch (error) { return googleMarketingFailure(error); }
}
