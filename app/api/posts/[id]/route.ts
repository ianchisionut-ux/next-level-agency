import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { parseManualDraft } from "@/lib/manual-draft";

const reviewInclude = {
  variants: { include: { account: { select: { accountName: true, isActive: true, workspaceId: true, platform: true } } } },
} satisfies Prisma.PostInclude;

const conflict = () => NextResponse.json(
  { error: "Postarea a fost modificată. Reîncarcă pagina înainte de a continua." }, { status: 409 }
);

async function assertAccess(userId: string, postId: string) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: reviewInclude,
  });
  if (!post) return { post: null, error: NextResponse.json({ error: "Postare inexistentă" }, { status: 404 }) };

  const member = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId, workspaceId: post.workspaceId } },
  });
  if (!member) {
    return { post: null, error: NextResponse.json({ error: "Nu ai acces la această postare" }, { status: 403 }) };
  }
  return { post, error: null, role: member.role };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });

    const { post, error, role } = await assertAccess(user.userId, id);
    if (error) return error;

    return NextResponse.json({ post, canEdit: role !== "VIEWER" });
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

    const { error, role } = await assertAccess(user.userId, id);
    if (error) return error;
    if (role === "VIEWER") return NextResponse.json({ error: "Ai acces doar pentru citire." }, { status: 403 });

    // Postarile publicate raman pe platformele sociale. Aici stergem doar
    // evidenta locala si datele analitice dependente din NextLevel.
    await prisma.$transaction([
      prisma.postSentiment.deleteMany({ where: { variant: { postId: id } } }),
      prisma.platformInsight.deleteMany({ where: { variant: { postId: id } } }),
      prisma.postVariant.deleteMany({ where: { postId: id } }),
      prisma.post.delete({ where: { id } }),
    ]);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Eroare la stergerea postarii:", err);
    return NextResponse.json({ error: "Nu am putut șterge postarea" }, { status: 500 });
  }
}

interface UpdatePostBody {
  scheduledAt?: string | null;
  approveSchedule?: boolean;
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
    if (approve && (post.status !== "DRAFT" || !body.expectedUpdatedAt ||
        body.variants !== undefined || body.manualContent !== undefined ||
        !proposed || proposed.getTime() !== post.scheduledAt?.getTime() || proposed.getTime() <= Date.now() ||
        post.manualDraft !== null || !post.variants.length || post.variants.some(v =>
          v.status !== "PENDING" || v.publishedAt || v.externalPostId || v.mediaUrls.length > 1 ||
          !["POST","REEL"].includes(v.publishFormat) || !v.account.isActive ||
          v.account.workspaceId !== post.workspaceId || v.platform !== v.account.platform))) {
      return NextResponse.json({ error: "Verifică data viitoare, conturile și formatul înainte de aprobare." }, { status: 409 });
    }
    const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const changed = await tx.post.updateMany({
        where: { id, status: post.status, updatedAt: post.updatedAt },
        data: {
          updatedAt: new Date(),
          scheduledAt: proposed,
          status: approve || (post.status === "SCHEDULED" && proposed) ? "SCHEDULED" : "DRAFT",
          ...(manual && body.manualContent !== undefined ? { manualDraft: { ...manual, content: body.manualContent } } : {}),
        },
      });
      if (!changed.count) return null;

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
    return NextResponse.json({ post: updated, canEdit: true });
  } catch (err) {
    console.error("Eroare la editarea postarii:", err);
    return NextResponse.json({ error: "Nu am putut edita postarea" }, { status: 500 });
  }
}
