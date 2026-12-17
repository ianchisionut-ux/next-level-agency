import { NextRequest, NextResponse } from "next/server";
import { activeClient, connectionInfo, manageConnection, readReports, publicError, AccessError, ChangedError } from "@/lib/paid-media/service";
import { beginConnection, noStore } from "@/lib/paid-media/oauth";
import { isProvider } from "@/lib/paid-media/catalog";
import { AdProviderError } from "@/lib/paid-media/types";

export const maxDuration = 60;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });
const failure = (e: unknown) => json({ error: publicError(e) }, e instanceof AccessError ? 403 : e instanceof ChangedError ? 409 : e instanceof AdProviderError ? 400 : 502);

export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    const context = await activeClient(params.get("workspaceId") ?? "");
    if (params.get("view") === "report") return json(await readReports(context, Number(params.get("days") ?? 28)));
    return json({ workspaceId: context.workspaceId, connections: await connectionInfo(context) });
  } catch (e) { return failure(e); }
}

export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("origin") !== req.nextUrl.origin || req.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return json({ error: "Cerere invalidă. Reîncarcă pagina." }, 403);
    }
    const body = await req.json().catch(() => null);
    if (!body || !isProvider(body.provider)) return json({ error: "Platforma nu este disponibilă." }, 400);
    const { workspaceId, provider, revision, action, accountId } = body;
    const context = await activeClient(workspaceId, true);
    if (action === "connect") return await beginConnection(workspaceId, context.userId, provider);
    if (!Number.isSafeInteger(revision) || !["discover", "select", "disconnect"].includes(action)) return json({ error: "Acțiune invalidă." }, 400);
    const choices = await manageConnection(context, provider, revision, action, accountId);
    return json({ workspaceId, choices, connections: await connectionInfo(context) });
  } catch (e) { return failure(e); }
}
