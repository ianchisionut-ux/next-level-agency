import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requiresReview, reviewFormatError } from "@/lib/editorial-format";

type ReviewVariant = {
  id: string;
  accountId: string;
  platform: string;
  publishFormat: string;
  content: string;
  mediaUrls: string[];
  scheduledAt: Date | null;
  platformSettings: unknown;
  account: { externalId: string; workspaceId: string; platform: string; isActive: boolean };
};
type ReviewPost = {
  id: string;
  workspaceId: string;
  campaignId: string | null;
  scheduledAt: Date | null;
  editorialApproval: unknown;
  variants: ReviewVariant[];
};

export async function canApprovePost(userId: string, role: string, workspaceId: string) {
  if (role !== "OWNER") return false;
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { editorialApproverId: true },
  });
  return !!workspace && (workspace.editorialApproverId === null || workspace.editorialApproverId === userId);
}

export function validDestination(post: ReviewPost, variant: ReviewVariant) {
  return variant.account.isActive && variant.account.workspaceId === post.workspaceId &&
    variant.platform === variant.account.platform && !!variant.account.externalId;
}

// Exclude delivery state, retry counters and auth tokens: those change independently
// of the approved creative. Preserve the order of every image inside a carousel.
function digest(post: ReviewPost) {
  const variants = [...post.variants].sort((a, b) => a.id.localeCompare(b.id)).map(v => [
    v.id, v.accountId, v.account.externalId, v.platform, v.publishFormat,
    v.content, v.mediaUrls, v.platformSettings,
  ]);
  return createHash("sha256").update(JSON.stringify([
    post.workspaceId, post.id, post.campaignId, post.scheduledAt, variants,
  ])).digest("hex");
}

export function makeApproval(post: ReviewPost, userId: string, acknowledgeStory: boolean) {
  return { userId, approvedAt: new Date().toISOString(), acknowledgeStory, digest: digest(post) };
}

export async function validApproval(post: ReviewPost) {
  const approval = post.editorialApproval as Partial<ReturnType<typeof makeApproval>> | null;
  if (!approval) return !requiresReview(post.campaignId, post.variants);
  if (!post.scheduledAt || typeof approval.userId !== "string" || !approval.userId ||
      typeof approval.approvedAt !== "string" || !(Date.parse(approval.approvedAt) < post.scheduledAt.getTime()) ||
      approval.digest !== digest(post) || post.variants.some(v => v.scheduledAt !== null ||
        !validDestination(post, v) || reviewFormatError(v) ||
        (v.publishFormat === "STORY" && approval.acknowledgeStory !== true))) return false;
  const member = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: approval.userId, workspaceId: post.workspaceId } },
    select: { role: true },
  });
  return !!member && canApprovePost(approval.userId, member.role, post.workspaceId);
}
