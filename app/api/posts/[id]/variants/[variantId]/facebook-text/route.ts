import { Prisma } from "@prisma/client";
import { decrypt } from "@/lib/crypto";
import { canApprovePost } from "@/lib/editorial-approval";
import { PLATFORM_META } from "@/lib/platform-meta";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspaceMember, getCurrentUser } from "@/lib/session";

type Params = { id: string; variantId: string };
type Context = { params: Promise<Params> };
type Scope = Params & { workspaceId: string; userId: string };
const limit = PLATFORM_META.FACEBOOK.charLimit!;
const conflict = "Postarea s-a modificat. Reîncarcă textul înainte de a confirma din nou.";
const uncertain = "Nu putem confirma modificarea. Verifică textul pe Facebook și reîncarcă postarea înainte de a încerca din nou.";
const reconnect = "Verifică permisiunile de citire și editare a postărilor și reconectează pagina Facebook.";

class EditError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function reply(body: { message: string; updatedAt: string } | { error: string }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  if (error instanceof EditError) return reply({ error: error.message }, error.status);
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2010" && error.meta?.code === "55P03") {
    return reply({ error: "O altă operațiune este în curs. Reîncarcă postarea după finalizarea ei." }, 409);
  }
  return reply({ error: "Nu am putut verifica postarea. Reîncarcă pagina." }, 500);
}

async function authorize(request: Request, context: Context): Promise<Scope> {
  const origin = request.headers.get("origin");
  if ((request.method === "PATCH" || origin !== null) && origin !== new URL(request.url).origin) {
    throw new EditError(403, "Cerere dintr-o sursă nepermisă.");
  }
  const user = await getCurrentUser();
  if (!user) throw new EditError(401, "Neautentificat.");
  const member = await getActiveWorkspaceMember(user.userId);
  if (!member || member.role !== "OWNER" || !await canApprovePost(user.userId, member.role, member.workspaceId)) {
    throw new EditError(403, "Doar proprietarul desemnat poate modifica postările publicate.");
  }
  return { ...await context.params, workspaceId: member.workspaceId, userId: user.userId };
}

async function readTarget(db: Prisma.TransactionClient, { id, variantId, workspaceId }: Scope) {
  const variant = await db.postVariant.findUnique({
    where: { id: variantId, postId: id, post: { workspaceId } },
    select: {
      platform: true, publishFormat: true, status: true, publishedAt: true, mediaUrls: true, externalPostId: true,
      post: { select: { updatedAt: true, status: true } },
      account: { select: {
        workspaceId: true, platform: true, isActive: true, externalId: true, accessToken: true, tokenExpiresAt: true,
      } },
    },
  });
  if (!variant) throw new EditError(404, "Varianta nu a fost găsită în spațiul activ.");
  const { account, post, externalPostId } = variant;
  if (account.workspaceId !== workspaceId || account.platform !== "FACEBOOK" || !account.isActive ||
      (account.tokenExpiresAt && account.tokenExpiresAt.getTime() <= Date.now())) {
    throw new EditError(403, reconnect);
  }
  if (!["PUBLISHED", "PARTIALLY_PUBLISHED"].includes(post.status) ||
      variant.platform !== "FACEBOOK" || variant.publishFormat !== "POST" ||
      variant.status !== "PUBLISHED" || !variant.publishedAt ||
      !variant.mediaUrls.every(url => /\.(jpe?g|png|webp)$/i.test(URL.parse(url)?.pathname ?? "")) ||
      !externalPostId || /^([1-9]\d*)_[1-9]\d*$/.exec(externalPostId)?.[1] !== account.externalId) {
    throw new EditError(409, "Se poate edita doar textul unei postări publicate în fluxul paginii Facebook.");
  }
  const appId = process.env.META_APP_ID;
  if (!appId) throw new EditError(503, "Configurarea aplicației Meta este incompletă.");
  const token = decrypt(account.accessToken);
  if (!token) throw new EditError(403, reconnect);
  return { externalPostId, pageId: account.externalId, appId, token, updatedAt: post.updatedAt, hasImages: variant.mediaUrls.length > 0 };
}

type Target = Awaited<ReturnType<typeof readTarget>>;
type GraphReply = {
  id?: string; message?: string; from?: { id?: string }; application?: { id?: string };
  is_published?: boolean; status_type?: string; success?: boolean; error?: { code?: number; message?: string };
};

// Only the existing Page post node is addressable. Never use /feed, /photos or a publish retry.
async function graph(target: Target, message?: string): Promise<GraphReply> {
  const editing = message !== undefined;
  const url = new URL(`https://graph.facebook.com/v25.0/${target.externalPostId}`);
  if (!editing) url.searchParams.set("fields", "id,message,from,application,is_published,status_type");
  let response: Response;
  let result: GraphReply;
  try {
    response = await fetch(url, {
      method: editing ? "POST" : "GET",
      headers: { Authorization: `Bearer ${target.token}`, ...(editing && { "Content-Type": "application/json" }) },
      body: editing ? JSON.stringify({ message }) : undefined,
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6_000),
    });
    result = await response.json();
  } catch {
    throw new EditError(502, editing ? uncertain : "Nu am putut citi postarea de pe Facebook.");
  }
  if (!response.ok || !result || result.error || (editing && result.success !== true)) {
    const code = result?.error?.code;
    if (response.status < 500 && code === 190) {
      throw new EditError(403, "Autorizarea paginii nu mai este validă. Reconectează pagina din „Conturi conectate” → „Facebook și Instagram”.");
    }
    if (response.status < 500 && (code === 10 || code === 200 || code === 283)) {
      const permission = ["pages_read_engagement", "pages_manage_posts", "pages_read_user_content"]
        .find(name => typeof result.error?.message === "string" && result.error.message.includes(name));
      const hint = permission ? ` Verifică permisiunea ${permission}.` : "";
      const operation = editing ? "modificarea textului" : "citirea postării";
      throw new EditError(403, `Facebook a refuzat ${operation} (cod ${code}).${hint} Verifică accesul la pagină în „Conturi conectate” → „Facebook și Instagram”.`);
    }
    throw new EditError(502, editing ? uncertain : "Facebook nu a permis citirea postării. Verifică dacă mai este disponibilă.");
  }
  return result;
}

async function currentMessage(target: Target) {
  const data = await graph(target);
  if (data.id !== target.externalPostId || data.from?.id !== target.pageId ||
      data.application?.id !== target.appId || data.is_published !== true ||
      /video|reel|story/i.test(data.status_type ?? "")) {
    throw new EditError(409, "Facebook nu confirmă o postare în flux publicată de această pagină prin aplicația Next Level.");
  }
  // Graph omits message on a photo with no caption.
  if (data.message === undefined && target.hasImages) return "";
  if (typeof data.message !== "string") {
    throw new EditError(502, "Nu am putut verifica textul de pe Facebook.");
  }
  return data.message;
}

export async function GET(request: Request, context: Context) {
  try {
    const target = await readTarget(prisma, await authorize(request, context));
    return reply({ message: await currentMessage(target), updatedAt: target.updatedAt.toISOString() });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  let acknowledged = false;
  try {
    const scope = await authorize(request, context);
    const { id, variantId, userId, workspaceId } = scope;
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      throw new EditError(415, "Se acceptă doar JSON.");
    }
    const body = await request.json().catch(() => null);
    if (body?.confirmed !== true || typeof body.message !== "string" ||
        typeof body.previousMessage !== "string" || typeof body.expectedUpdatedAt !== "string" ||
        Object.keys(body).some(key => !["confirmed", "message", "previousMessage", "expectedUpdatedAt"].includes(key))) {
      throw new EditError(400, "Verifică postarea și confirmă explicit modificarea textului.");
    }
    const message: string = body.message.trim();
    if (!message || message.length > limit || /[\u0000\uD800-\uDFFF]/u.test(message) || message === body.previousMessage.trim()) {
      throw new EditError(400, `Introdu un text nou de cel mult ${limit.toLocaleString("ro-RO")} de caractere.`);
    }
    const updatedAt = await prisma.$transaction(async tx => {
      // Same lock order as DELETE. Do not spend the remote write deadline waiting for another editor.
      const deadline = Date.now() + 20_000;
      const posts = await tx.$queryRaw<{ updatedAt: Date }[]>(Prisma.sql`
        SELECT "updatedAt" FROM "Post" WHERE "id" = ${id} AND "workspaceId" = ${workspaceId} FOR UPDATE NOWAIT
      `);
      if (posts[0]?.updatedAt.toISOString() !== body.expectedUpdatedAt) throw new EditError(409, conflict);
      const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT v."id" FROM "PostVariant" v
        JOIN "ConnectedAccount" a ON a."id" = v."accountId" AND a."workspaceId" = ${workspaceId}
        JOIN "Workspace" w ON w."id" = a."workspaceId"
        JOIN "WorkspaceMember" m ON m."workspaceId" = w."id" AND m."userId" = ${userId}
        WHERE v."id" = ${variantId} AND v."postId" = ${id} AND m."role" = 'OWNER'
          AND (w."editorialApproverId" IS NULL OR w."editorialApproverId" = m."userId")
        FOR UPDATE OF v NOWAIT FOR SHARE OF a, w, m NOWAIT
      `);
      if (!locked.length) throw new EditError(409, conflict);
      const target = await readTarget(tx, scope);
      if (await currentMessage(target) !== body.previousMessage) throw new EditError(409, conflict);
      if (deadline - Date.now() < 9_000) throw new EditError(503, "Verificarea a durat prea mult. Reîncarcă postarea.");
      await graph(target, message);
      acknowledged = true;
      const hashtags = [...new Set(Array.from(message.matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu), match => match[1]))];
      await tx.postVariant.update({
        where: { id: variantId, postId: id, externalPostId: target.externalPostId },
        data: { content: message, hashtags },
      });
      const post = await tx.post.update({
        where: { id, workspaceId, updatedAt: target.updatedAt },
        data: { updatedAt: new Date(Math.max(Date.now(), target.updatedAt.getTime() + 1)) },
        select: { updatedAt: true },
      });
      return post.updatedAt;
    }, { timeout: 20_000 });
    return reply({ message, updatedAt: updatedAt.toISOString() });
  } catch (error) {
    if (acknowledged) return reply({ error: "Facebook a confirmat modificarea, dar salvarea în Next Level nu a putut fi confirmată. Verifică postarea pe Facebook." }, 502);
    return failure(error);
  }
}
