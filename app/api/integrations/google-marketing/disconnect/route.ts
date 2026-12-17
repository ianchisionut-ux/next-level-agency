import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getGoogleMarketingContext } from "@/lib/google-marketing";
import { GoogleMarketingError, GOOGLE_MARKETING_STATE_COOKIE } from "@/lib/google-marketing-oauth";
import { googleMarketingFailure, privateHeaders } from "../_shared";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.workspaceId !== "string" || !Number.isInteger(body.revision)) throw new GoogleMarketingError("INVALID_SELECTION", "Reîncarcă integrarea înainte de deconectare.");
    const context = await getGoogleMarketingContext(body.workspaceId, true);
    await prisma.$transaction(async transaction => {
      const owner = await transaction.workspaceMember.findUnique({ where: { userId_workspaceId: { userId: context.userId, workspaceId: context.workspaceId } }, select: { role: true } });
      if (owner?.role !== "OWNER") throw new GoogleMarketingError("ACCESS_DENIED", "Nu mai poți modifica integrarea acestui spațiu.", 403);
      const changed = await transaction.workspaceGoogleMarketingConnection.updateMany({ where: { workspaceId: context.workspaceId, revision: body.revision }, data: {
        accessToken: null, refreshToken: null, tokenExpiresAt: null, scopes: [], ga4PropertyId: null, ga4PropertyName: null, searchConsoleSiteUrl: null,
        connectedAt: null, connectedByUserId: null, oauthNonceHash: null, oauthUserId: null, oauthExpiresAt: null, revision: { increment: 1 },
      } });
      if (changed.count !== 1) throw new GoogleMarketingError("STALE_SELECTION", "Integrarea s-a modificat. Reîncarcă pagina înainte de deconectare.", 409);
    });
    // Revoking Google's app-level grant would also break this operator's other clients.
    const response = NextResponse.json({ workspaceId: context.workspaceId, disconnected: true }, { headers: privateHeaders });
    response.cookies.delete(GOOGLE_MARKETING_STATE_COOKIE);
    return response;
  } catch (error) { return googleMarketingFailure(error); }
}
