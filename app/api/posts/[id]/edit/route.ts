import { NextRequest, NextResponse } from "next/server";
import { Prisma, type PostStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspaceMember, getCurrentUser } from "@/lib/session";
import { reviewFormatError } from "@/lib/editorial-format";
import { PLATFORM_META, PLATFORM_ORDER, type PlatformKey } from "@/lib/platform-meta";

class EditError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const conflict = () => new EditError("Postarea a fost modificată. Reîncarcă pagina înainte de a continua.", 409);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[\w-]{1,128}$/.test(value);
const strings = (value: unknown, limit: number, length: number): value is string[] =>
  Array.isArray(value) && value.length <= limit && value.every(item =>
    typeof item === "string" && item.trim() && item.length <= length && !item.includes("\0"));

function timestamp(input: unknown) {
  if (typeof input !== "string" || !Number.isFinite(Date.parse(input)) ||
      new Date(input).toISOString() !== input.replace(/(:\d\d)Z$/, "$1.000Z")) {
    throw new EditError("Data postării nu este validă.");
  }
  return new Date(input);
}

function settingsFor(platform: PlatformKey, settings: unknown) {
  if (platform !== "TIKTOK") {
    if (settings != null) throw new EditError("Setările TikTok pot fi folosite doar pe TikTok.");
    return Prisma.DbNull;
  }
  const privacy = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"];
  if (!record(settings) || typeof settings.privacyLevel !== "string" || !privacy.includes(settings.privacyLevel)) {
    throw new EditError("Alege vizibilitatea postării TikTok.");
  }
  const options: Record<string, string | boolean> = { privacyLevel: settings.privacyLevel };
  for (const key of ["allowComment", "allowDuet", "allowStitch", "commercialDisclosure", "brandContentToggle", "brandOrganicToggle", "isAigc"]) {
    if (typeof settings[key] !== "boolean") throw new EditError("Verifică opțiunile TikTok.");
    options[key] = settings[key];
  }
  if (options.commercialDisclosure !== (options.brandOrganicToggle || options.brandContentToggle) ||
      (options.brandContentToggle && options.privacyLevel === "SELF_ONLY")) {
    throw new EditError("Verifică declarația de conținut comercial TikTok.");
  }
  return options;
}

function parseVariant(input: unknown) {
  if (!record(input) || !identifier(input.accountId) || typeof input.platform !== "string" ||
      !PLATFORM_ORDER.includes(input.platform as PlatformKey) || typeof input.content !== "string" ||
      input.content.includes("\0") || typeof input.publishFormat !== "string" ||
      !strings(input.mediaUrls, 10, 2048) || !strings(input.contentTags, 50, 100)) {
    throw new EditError("Verifică platforma, textul, fișierele și etichetele.");
  }
  const platform = input.platform as PlatformKey;
  const { accountId, content, mediaUrls, contentTags, publishFormat } = input;
  const meta = PLATFORM_META[platform];
  if (meta.charLimit && [...content].length > meta.charLimit) {
    throw new EditError(`Scurtează textul pentru ${meta.label} la cel mult ${meta.charLimit} de caractere.`);
  }
  const formatError = reviewFormatError({ platform, content, mediaUrls, publishFormat });
  if (formatError) throw new EditError(formatError);
  if ((platform === "TIKTOK" || platform === "GOOGLE_BUSINESS") && publishFormat !== "POST") {
    throw new EditError("Story și Reel sunt disponibile doar pe Facebook și Instagram.");
  }
  const video = mediaUrls.length === 1 && /\.(mp4|mov)$/i.test(new URL(mediaUrls[0]).pathname);
  if (platform === "TIKTOK" && !video) throw new EditError("Pentru TikTok alege un clip MP4 sau MOV.");
  if (platform === "GOOGLE_BUSINESS" && video) throw new EditError("Pentru Google Business alege o fotografie.");

  const hashtags = publishFormat === "STORY" ? [] :
    [...new Set(Array.from(content.matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu), match => match[1]))];
  // Never spread request data or a delivered variant into a new revision.
  return {
    accountId, platform, content, mediaUrls, contentTags, hashtags, publishFormat,
    platformSettings: settingsFor(platform, input.platformSettings),
    status: "PENDING" as const, scheduledAt: null, externalPostId: null,
    publishedAt: null, retryCount: 0, errorLog: null,
  };
}

function isWorkspaceUpload(raw: string, workspaceId: string) {
  const url = new URL(raw); // Already checked for HTTPS and credentials by reviewFormatError.
  const prefix = `/post-edits/${workspaceId}/`;
  // Match the configured Vercel Blob store as well as the client upload namespace.
  const storeId = process.env.BLOB_STORE_ID?.trim().replace(/^store_/, "") ||
    process.env.BLOB_READ_WRITE_TOKEN?.split("_", 4)[3];
  return !!storeId && url.hostname === `${storeId.toLowerCase()}.public.blob.vercel-storage.com` &&
    raw === url.href && !url.port && !url.search && !url.hash && url.pathname.startsWith(prefix) &&
    /^[\w-]+\.(jpe?g|png|webp|mp4|mov)$/i.test(url.pathname.slice(prefix.length));
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) throw new EditError("Neautentificat.", 401);
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      throw new EditError("Cererea trebuie trimisă în format JSON.", 415);
    }
    const body: unknown = await req.json().catch(() => null);
    if (!record(body) || !identifier(body.workspaceId) || (body.mode !== "edit" && body.mode !== "copy") ||
        (body.title != null && (typeof body.title !== "string" || body.title.length > 200 || body.title.includes("\0"))) ||
        (body.campaignId !== null && !identifier(body.campaignId)) || typeof body.useSameContent !== "boolean" ||
        !Array.isArray(body.variants) || !body.variants.length || body.variants.length > 32) {
      throw new EditError("Verifică datele postării și alege cel puțin un cont.");
    }
    const { workspaceId, campaignId, mode, useSameContent } = body;
    const member = await getActiveWorkspaceMember(user.userId, workspaceId);
    if (!member || member.role === "VIEWER") throw new EditError("Nu poți edita postări în acest spațiu.", 403);
    const expected = timestamp(body.expectedUpdatedAt);
    const variants = body.variants.map(parseVariant);
    const destinations = new Set(variants.map(v => v.accountId));
    if (destinations.size !== variants.length) throw new EditError("Alege fiecare cont o singură dată.");
    const draft = {
      title: body.title?.trim() || null, campaignId, useSameContent,
      status: "DRAFT" as const, editorialApproval: Prisma.DbNull,
      scheduledAt: body.proposedAt === null ? null : timestamp(body.proposedAt),
    };

    const saved = await prisma.$transaction(async tx => {
      // The scheduler claims the parent first. Manual retries claim a variant.
      // Lock in the same order as deletion and check the revision after waiting.
      const [post] = await tx.$queryRaw<Array<{
        status: PostStatus; updatedAt: Date; manual: boolean; role: string; editorialApproverId: string | null;
      }>>(Prisma.sql`
        SELECT p.status, p."updatedAt", p."manualDraft" IS NOT NULL AS manual, m.role, w."editorialApproverId"
        FROM "Post" p JOIN "Workspace" w ON w.id = p."workspaceId"
        JOIN "WorkspaceMember" m ON m."workspaceId" = w.id AND m."userId" = ${user.userId}
        WHERE p.id = ${id} AND w.id = ${workspaceId} FOR UPDATE OF p FOR SHARE OF w, m
      `);
      if (!post) throw new EditError("Postarea nu a fost găsită.", 404);
      if (post.role === "VIEWER") throw new EditError("Ai acces doar pentru citire.", 403);
      if (post.updatedAt.getTime() !== expected.getTime() || post.status === "PUBLISHING" || post.manual) throw conflict();
      if (mode === "edit" && post.status !== "DRAFT") {
        if (post.status !== "SCHEDULED") throw conflict();
        if (post.role !== "OWNER" || (post.editorialApproverId !== null && post.editorialApproverId !== user.userId)) {
          throw new EditError("Doar proprietarul desemnat poate retrage programarea.", 403);
        }
        if (body.confirmUnschedule !== true) throw new EditError("Confirmă retragerea programării înainte de salvare.", 409);
      }
      const original = await tx.$queryRaw<Array<{
        id: string; accountId: string; platform: string; mediaUrls: string[]; status: string;
        publishedAt: Date | null; externalPostId: string | null; tracked: boolean;
      }>>(Prisma.sql`
        SELECT v.id, v."accountId", v.platform, v."mediaUrls", v.status, v."publishedAt", v."externalPostId",
          (EXISTS (SELECT 1 FROM "PlatformInsight" WHERE "variantId" = v.id)
            OR EXISTS (SELECT 1 FROM "PostSentiment" WHERE "variantId" = v.id)) AS tracked
        FROM "PostVariant" v WHERE v."postId" = ${id} ORDER BY v.id FOR UPDATE OF v
      `);
      if (!original.length || original.some(v => v.status === "PUBLISHING" ||
          (mode === "edit" && (v.status !== "PENDING" || v.publishedAt || v.externalPostId || v.tracked)))) throw conflict();

      const accounts = await tx.connectedAccount.findMany({
        where: { workspaceId, id: { in: [...destinations, ...original.map(v => v.accountId)] } },
        select: { id: true, isActive: true, externalId: true, platform: true },
      });
      if (original.some(v => !accounts.some(a => a.id === v.accountId && a.platform === v.platform)) ||
          variants.some(v => !accounts.some(a => a.id === v.accountId && a.platform === v.platform && a.isActive && a.externalId))) {
        throw new EditError("Verifică platformele și conturile active ale spațiului.", 403);
      }
      if (campaignId && !await tx.campaign.findUnique({ where: { id: campaignId, workspaceId }, select: { id: true } })) {
        throw new EditError("Campania nu aparține acestui spațiu.");
      }
      const existing = new Set(original.flatMap(v => v.mediaUrls));
      if (variants.some(v => v.mediaUrls.some(raw => !existing.has(raw) && !isWorkspaceUpload(raw, workspaceId)))) {
        throw new EditError("Folosește fișierele postării sau încarcă fișiere în acest spațiu.", 403);
      }

      if (mode === "copy") {
        return tx.post.create({ data: { workspaceId, ...draft, variants: { create: variants } }, select: { id: true } });
      }
      const changed = await tx.post.updateMany({
        where: { id, workspaceId, updatedAt: post.updatedAt, status: post.status },
        data: { ...draft, updatedAt: new Date(Math.max(Date.now(), expected.getTime() + 1)) },
      });
      if (!changed.count) throw conflict();
      const kept = new Set<string>();
      for (const variant of variants) {
        // A manual send may already have read the scheduled version and be waiting
        // to claim its variant ID. Retire those IDs when withdrawing a schedule.
        const previous = post.status === "DRAFT" && original.find(v => v.accountId === variant.accountId);
        if (previous) {
          await tx.postVariant.update({ where: { id: previous.id, postId: id, status: "PENDING" }, data: variant });
          kept.add(previous.id);
        } else {
          await tx.postVariant.create({ data: { ...variant, postId: id } });
        }
      }
      const removed = original.filter(v => !kept.has(v.id)).map(v => v.id);
      if (removed.length) {
        const deleted = await tx.postVariant.deleteMany({ where: { postId: id, status: "PENDING", id: { in: removed } } });
        if (deleted.count !== removed.length) throw conflict();
      }
      return { id };
    });
    return NextResponse.json(saved, { status: mode === "copy" ? 201 : 200 });
  } catch (error) {
    if (error instanceof EditError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Nu am putut salva ciorna. Reîncarcă pagina și încearcă din nou." }, { status: 500 });
  }
}
