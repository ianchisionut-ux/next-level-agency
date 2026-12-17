import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getActiveWorkspaceMember } from "@/lib/session";
import { parseManualDraft } from "@/lib/manual-draft";
import { canApprovePost, makeApproval, validDestination } from "@/lib/editorial-approval";
import { requiresReview, reviewFormatError } from "@/lib/editorial-format";

const reviewInclude = {
  variants: { include: { account: { select: { accountName: true, isActive: true, workspaceId: true, platform: true, externalId: true } } } },
} satisfies Prisma.PostInclude;

const conflict = () => NextResponse.json(
  { error: "Postarea a fost modificată. Reîncarcă pagina înainte de a continua." }, { status: 409 }
);

async function assertAccess(userId: string, postId: string) {
  const member = await getActiveWorkspaceMember(userId);
  if (!member) return { post: null, error: NextResponse.json({ error: "Nu ai acces la spațiul activ" }, { status: 403 }) };
  const post = await prisma.post.findUnique({
    where: { id: postId, workspaceId: member.workspaceId },
    include: reviewInclude,
  });
  if (!post) return { post: null, error: NextResponse.json({ error: "Postare inexistentă" }, { status: 404 }) };

  return { post, error: null, role: member.role };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });

    const { post, error, role } = await assertAccess(user.userId, id);
    if (error) return error;

    return NextResponse.json({ post, canEdit: role !== "VIEWER", canApprove: await canApprovePost(user.userId, role, post.workspaceId) });
  } catch (err) {
    console.error("Eroare la incarcarea postarii:", err);
    return NextResponse.json({ error: "Nu am putut încărca postarea" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });

    const { post, error, role } = await assertAccess(user.userId, id);
    if (error) return error;
    if (role === "VIEWER") return NextResponse.json({ error: "Ai acces doar pentru citire." }, { status: 403 });

    const result = await prisma.$transaction(async tx => {
      // The scheduler first claims this Post row. Holding its lock means either
      // its claim wins and deletion stops, or deletion cancels it before it can
      // claim a scheduled revision. Lock variants too: manual retries claim a
      // variant directly and must not race deletion while sending to a provider.
      const locked = await tx.$queryRaw<Array<{ status: string; updatedAt: Date }>>(Prisma.sql`
        SELECT "status", "updatedAt" FROM "Post"
        WHERE "id" = ${id} AND "workspaceId" = ${post.workspaceId}
        FOR UPDATE
      `);
      if (!locked.length) return "missing";
      if (locked[0].status === "PUBLISHING") return "publishing";
      if (locked[0].status !== post.status || locked[0].updatedAt.getTime() !== post.updatedAt.getTime()) return "changed";

      const variants = await tx.$queryRaw<Array<{ status: string }>>(Prisma.sql`
        SELECT "status" FROM "PostVariant" WHERE "postId" = ${id}
        ORDER BY "id" FOR UPDATE
      `);
      if (variants.some(variant => variant.status === "PUBLISHING")) return "publishing";

      const cancelled = await tx.post.updateMany({
        where: { id, workspaceId: post.workspaceId, status: post.status, updatedAt: post.updatedAt },
        data: { status: "DRAFT", scheduledAt: null, editorialApproval: Prisma.DbNull },
      });
      if (!cancelled.count) return "changed";

      // Published posts remain on social platforms; delete only local history.
      await tx.postSentiment.deleteMany({ where: { variant: { postId: id } } });
      await tx.platformInsight.deleteMany({ where: { variant: { postId: id } } });
      await tx.postVariant.deleteMany({ where: { postId: id } });
      await tx.post.delete({ where: { id, workspaceId: post.workspaceId } });
      return "deleted";
    });
    if (result === "publishing") {
      return NextResponse.json({ error: "Postarea se publică acum. Așteaptă finalizarea și reîncarcă pagina înainte de ștergere." }, { status: 409 });
    }
    if (result === "changed") return conflict();
    if (result === "missing") return NextResponse.json({ error: "Postare inexistentă" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Eroare la stergerea postarii:", err);
    return NextResponse.json({ error: "Nu am putut șterge postarea" }, { status: 500 });
  }
}

interface UpdatePostBody {
  scheduledAt?: string | null;
  approveSchedule?: boolean;
  acknowledgeStory?: boolean;
  revokeApproval?: boolean;
  expectedUpdatedAt?: string;
  expectedStatus?: string;
  manualContent?: string;
  variants?: Array<{ id: string; content: string; mediaUrls: string[]; scheduledAt?: string | null; publishFormat?: "POST" | "STORY" | "REEL" }>;
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });

    const { post, error, role } = await assertAccess(user.userId, id);
    if (error) return error;
    if (role === "VIEWER") return NextResponse.json({ error: "Ai acces doar pentru citire." }, { status: 403 });

    const body: UpdatePostBody = await req.json();
    if ((post.status !== "DRAFT" && post.status !== "SCHEDULED") ||
        (body.expectedStatus !== undefined && body.expectedStatus !== post.status) ||
        (body.expectedUpdatedAt !== undefined && post.updatedAt.toISOString() !== body.expectedUpdatedAt)) return conflict();

    const manual = parseManualDraft(post.manualDraft);
    const proposed = body.scheduledAt === undefined ? post.scheduledAt :
      body.scheduledAt === null ? null : new Date(body.scheduledAt);
    if (proposed && !Number.isFinite(proposed.getTime())) {
      return NextResponse.json({ error: "Data propusă nu este validă." }, { status: 400 });
    }
    if (body.manualContent !== undefined && (!manual || typeof body.manualContent !== "string" ||
        !body.manualContent.trim() || post.status !== "DRAFT" || post.variants.length > 0)) {
      return NextResponse.json({ error: "Verifică textul ciornei manuale." }, { status: 400 });
    }
    if (body.variants !== undefined && (!Array.isArray(body.variants) ||
        body.variants.some(v => !v || typeof v.content !== "string" ||
          !post.variants.some(saved => saved.id === v.id && saved.status === "PENDING")))) {
      return NextResponse.json({ error: "Varianta nu poate fi modificată." }, { status: 400 });
    }
    // Approval is its own action against the exact saved revision the editor reviewed.
    const approve = body.approveSchedule === true;
    const revoke = body.revokeApproval === true;
    const review = requiresReview(post.campaignId, post.variants) || !!post.editorialApproval;
    const canApprove = await canApprovePost(user.userId, role, post.workspaceId);
    if ((approve || revoke) && !canApprove) {
      return NextResponse.json({ error: "Doar proprietarul desemnat poate aproba sau retrage programarea." }, { status: 403 });
    }
    if (post.status === "SCHEDULED" && review && !revoke) {
      return NextResponse.json({ error: "Retrage aprobarea înainte de a modifica data sau conținutul." }, { status: 409 });
    }
    if (approve || revoke) {
      if (approve === revoke || !body.expectedUpdatedAt || body.variants !== undefined ||
          body.manualContent !== undefined || post.manualDraft !== null || !post.variants.length ||
          post.variants.some(v => v.status !== "PENDING" || v.publishedAt || v.externalPostId) ||
          (revoke && (post.status !== "SCHEDULED" || body.scheduledAt !== undefined))) return conflict();
    }
    if (approve) {
      if (post.status !== "DRAFT" || !proposed || proposed.getTime() !== post.scheduledAt?.getTime() ||
          proposed.getTime() <= Date.now() || post.variants.some(v => !validDestination(post, v))) {
        return NextResponse.json({ error: "Verifică data viitoare și conturile înainte de aprobare." }, { status: 409 });
      }
      const formatError = post.variants.map(reviewFormatError).find(Boolean);
      if (formatError) return NextResponse.json({ error: formatError }, { status: 409 });
      if (post.variants.some(v => v.publishFormat === "STORY") && body.acknowledgeStory !== true) {
        return NextResponse.json({ error: "Confirmă că în Story se publică doar fișierul media." }, { status: 409 });
      }
    }
    const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const changed = await tx.post.updateMany({
        where: { id, status: post.status, updatedAt: post.updatedAt },
        data: {
          updatedAt: new Date(),
          scheduledAt: proposed,
          status: approve || (!revoke && post.status === "SCHEDULED" && proposed) ? "SCHEDULED" : "DRAFT",
          editorialApproval: approve ? makeApproval(post, user.userId, body.acknowledgeStory === true) : Prisma.DbNull,
          ...(manual && body.manualContent !== undefined ? { manualDraft: { ...manual, content: body.manualContent } } : {}),
        },
      });
      if (!changed.count) return null;
      if (approve || revoke) {
        await tx.postVariant.updateMany({
          where: { postId: id, status: "PENDING" },
          data: { scheduledAt: null, errorLog: null, retryCount: 0 },
        });
      }

      for (const v of body.variants ?? []) {
        await tx.postVariant.update({
          where: { id: v.id, postId: id, status: "PENDING" },
          data: {
            content: v.content,
          },
        });
      }
      return tx.post.findUniqueOrThrow({ where: { id }, include: reviewInclude });
    });
    if (!updated) return conflict();
    return NextResponse.json({ post: updated, canEdit: true, canApprove });
  } catch (err) {
    console.error("Eroare la editarea postarii:", err);
    return NextResponse.json({ error: "Nu am putut edita postarea" }, { status: 500 });
  }
}
