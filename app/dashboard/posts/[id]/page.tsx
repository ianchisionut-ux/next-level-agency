import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { PostDetail } from "@/app/components/posts/post-detail";

export const dynamic = "force-dynamic";

export default async function PostDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const post = await prisma.post.findUnique({
    where: { id },
    select: {
      id: true,
      workspaceId: true,
      title: true,
      status: true,
      scheduledAt: true,
      updatedAt: true,
      manualDraft: true,
      variants: {
        select: {
          id: true,
          platform: true,
          publishFormat: true,
          content: true,
          mediaUrls: true,
          status: true,
          errorLog: true,
          retryCount: true,
          scheduledAt: true,
          publishedAt: true,
          account: { select: { accountName: true } },
        },
      },
    },
  });
  if (!post) notFound();

  const member = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: user.userId, workspaceId: post.workspaceId } },
  });
  if (!member) notFound();

  return <PostDetail key={post.id} post={post} canEdit={member.role !== "VIEWER"} />;
}
