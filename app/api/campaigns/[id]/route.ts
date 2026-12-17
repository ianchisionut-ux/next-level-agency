import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getActiveWorkspaceMember } from "@/lib/session";

async function assertAccess(userId: string, campaignId: string) {
  const member = await getActiveWorkspaceMember(userId);
  if (!member) return { error: NextResponse.json({ error: "Nu ai acces la spațiul activ" }, { status: 403 }) };
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId, workspaceId: member.workspaceId } });
  if (!campaign) return { error: NextResponse.json({ error: "Campanie inexistentă" }, { status: 404 }) };

  return { campaign, role: member.role };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });

    const { campaign, error } = await assertAccess(user.userId, id);
    if (error) return error;

    const posts = await prisma.post.findMany({
      where: { campaignId: id, workspaceId: campaign.workspaceId },
      include: { variants: { include: { account: { select: { id: true, accountName: true } }, insights: true } } },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ campaign, posts });
  } catch (err) {
    console.error("Eroare la incarcarea campaniei:", err);
    return NextResponse.json({ error: "Nu am putut încărca campania" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });

    const { error, campaign: current, role } = await assertAccess(user.userId, id);
    if (error) return error;
    if (role === "VIEWER") return NextResponse.json({ error: "Ai acces doar pentru citire." }, { status: 403 });

    const body = await req.json();
    const campaign = await prisma.campaign.update({
      where: { id, workspaceId: current.workspaceId },
      data: {
        name: body.name?.trim(),
        description: body.description?.trim() || null,
        goal: body.goal !== undefined ? (body.goal ? Number(body.goal) : null) : undefined,
        startDate: body.startDate !== undefined ? (body.startDate ? new Date(body.startDate) : null) : undefined,
        endDate: body.endDate !== undefined ? (body.endDate ? new Date(body.endDate) : null) : undefined,
      },
    });

    return NextResponse.json({ campaign });
  } catch (err) {
    console.error("Eroare la editarea campaniei:", err);
    return NextResponse.json({ error: "Nu am putut edita campania" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });

    const { error, campaign, role } = await assertAccess(user.userId, id);
    if (error) return error;
    if (role === "VIEWER") return NextResponse.json({ error: "Ai acces doar pentru citire." }, { status: 403 });

    // Nu stergem postarile - doar le "desprindem" din campanie
    await prisma.$transaction([
      prisma.post.updateMany({ where: { campaignId: id, workspaceId: campaign.workspaceId }, data: { campaignId: null } }),
      prisma.campaign.delete({ where: { id, workspaceId: campaign.workspaceId } }),
    ]);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Eroare la stergerea campaniei:", err);
    return NextResponse.json({ error: "Nu am putut șterge campania" }, { status: 500 });
  }
}
