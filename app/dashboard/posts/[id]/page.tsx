import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getActiveWorkspaceMember } from "@/lib/session";
import { canApprovePost } from "@/lib/editorial-approval";
import { PostDetail } from "@/app/components/posts/post-detail";

export const dynamic = "force-dynamic";

export default async function PostDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const member = await getActiveWorkspaceMember(user.userId);
  if (!member) notFound();

  const post = await prisma.post.findUnique({
    where: { id, workspaceId: member.workspaceId },
    select: {
      id: true,
      workspaceId: true,
      campaignId: true,
      editorialApproval: true,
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
          externalPostId: true,
          errorLog: true,
          retryCount: true,
          scheduledAt: true,
          publishedAt: true,
          account: { select: { accountName: true, isActive: true, externalId: true, workspaceId: true } },
        },
      },
    },
  });
  if (!post) notFound();

  return (
    <PostDetail
      key={post.id + post.updatedAt.toISOString()}
      post={{ ...post, editorialApproval: Boolean(post.editorialApproval),
        variants: post.variants.map(({ externalPostId, account, ...variant }) => ({
          ...variant, account: { accountName: account.accountName },
          facebookFeed: (post.status === "PUBLISHED" || post.status === "PARTIALLY_PUBLISHED") &&
            variant.platform === "FACEBOOK" && variant.status === "PUBLISHED" && !!variant.publishedAt &&
            variant.publishFormat === "POST" && account.isActive && account.workspaceId === post.workspaceId &&
            !!externalPostId && /^\d+_\d+$/.test(externalPostId) && externalPostId.split("_")[0] === account.externalId &&
            variant.mediaUrls.every(url => /\.(jpe?g|png|webp)$/i.test(URL.parse(url)?.pathname ?? "")),
        })),
      }}
      canEdit={member.role !== "VIEWER"}
      canApprove={await canApprovePost(user.userId, member.role, post.workspaceId)}
    />
  );
}
