import { prisma } from "@/lib/prisma";
import { ensureFreshToken } from "@/lib/token-refresh";
import { publishToFacebook, publishToInstagram } from "@/lib/publishers/meta";
import { publishToTikTok } from "@/lib/publishers/tiktok";
import { publishToGoogleBusiness } from "@/lib/publishers/google-business";
import type { Platform, PostVariant, ConnectedAccount } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { requiresReview } from "@/lib/editorial-format";
import { validApproval } from "@/lib/editorial-approval";

const MAX_RETRIES = 3;
type Target = PostVariant & { account: ConnectedAccount };

// A direct composer request is scoped to its new post. The authenticated cron
// picks up the rest, including variants deferred to a later minute.
export async function processScheduledVariants(onlyPostId?: string) {
  const now = new Date();
  const duePosts = await prisma.post.findMany({
    where: {
      ...(onlyPostId ? { id: onlyPostId } : {}),
      status: "SCHEDULED",
      scheduledAt: { lte: now },
      variants: { some: { status: "PENDING", OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] } },
    },
    include: { variants: { include: { account: true } } },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    take: 4,
  });
  const results: Array<{ postId: string; variantId: string; success: boolean }> = [];

  for (const post of duePosts) {
    // Don't publish an orphan, a changed payload or a revoked owner's approval.
    const current = { id: post.id, status: "SCHEDULED" as const, updatedAt: post.updatedAt, scheduledAt: { lte: now } };
    if (post.manualDraft || !(await validApproval(post))) {
      const untouched = post.variants.every(v => v.status === "PENDING" && !v.publishedAt && !v.externalPostId);
      await prisma.post.updateMany({
        where: current,
        data: { status: untouched ? "DRAFT" : "PARTIALLY_PUBLISHED", editorialApproval: Prisma.DbNull },
      });
      continue;
    }
    const claimed = await prisma.post.updateMany({ where: current, data: { status: "PUBLISHING" } });
    if (!claimed.count) continue;

    const due = post.variants.filter(v => v.status === "PENDING" && (!v.scheduledAt || v.scheduledAt <= now));
    await Promise.all(due.map(async variant => {
      const result = await publishVariant(variant, post.workspaceId, true);
      results.push({ postId: post.id, variantId: variant.id, success: result.success });
    }));
    await recomputePostStatus(post.id);
  }
  return results;
}

async function publishVariant(variant: Target, workspaceId: string, automatic: boolean) {
  // A second worker or a manual retry may race the first worker.
  const claimed = await prisma.postVariant.updateMany({
    where: {
      id: variant.id, postId: variant.postId, status: variant.status,
      publishedAt: null, externalPostId: null,
      post: automatic ? { status: "PUBLISHING" } : { status: { notIn: ["DRAFT", "PUBLISHING"] } },
    },
    data: { status: "PUBLISHING", ...(automatic ? {} : { retryCount: 0, errorLog: null }) },
  });
  if (!claimed.count) return { success: false, error: "Varianta a fost deja preluată sau modificată." };

  let result: { success: boolean; externalPostId?: string; error?: string; retryable?: boolean };
  try {
    if (!variant.account.isActive || variant.account.workspaceId !== workspaceId || variant.account.platform !== variant.platform) {
      result = { success: false, error: "Destinația nu mai este activă în acest spațiu.", retryable: false };
    } else {
      const accessToken = await ensureFreshToken(variant.account);
      result = await dispatchToPlatform(variant.platform, {
        accessToken,
        externalId: variant.account.externalId,
        content: variant.content,
        mediaUrls: variant.mediaUrls,
        publishFormat: variant.publishFormat as "POST" | "STORY" | "REEL",
        platformSettings: variant.platformSettings as Record<string, unknown> | null,
      });
    }
  } catch {
    result = { success: false, retryable: false, error: "Verifică autorizarea contului și rezultatul pe platformă înainte de a reîncerca." };
  }

  if (result.success) {
    await prisma.postVariant.update({
      where: { id: variant.id },
      data: { status: "PUBLISHED", externalPostId: result.externalPostId, publishedAt: new Date(), errorLog: null },
    });
  } else {
    // A lost response to media_publish may actually mean it went live.
    // Retry Meta only if preparation failed before the final API request.
    const meta = variant.platform === "FACEBOOK" || variant.platform === "INSTAGRAM";
    const safeToRetry = meta ? result.retryable === true : result.retryable !== false;
    await prisma.postVariant.update({
      where: { id: variant.id },
      data: {
        status: safeToRetry && (automatic ? variant.retryCount : 0) < MAX_RETRIES ? "PENDING" : "FAILED",
        errorLog: result.error || "Publicarea nu s-a putut confirma.",
        retryCount: { increment: 1 },
      },
    });
  }
  return result;
}

export async function publishVariantNow(variantId: string) {
  const target = await prisma.postVariant.findUniqueOrThrow({
    where: { id: variantId },
    include: { account: true, post: { include: { variants: true } } },
  });
  const { post } = target;
  if (post.status === "DRAFT" || post.status === "PUBLISHING" || post.manualDraft || post.editorialApproval ||
      requiresReview(post.campaignId, post.variants) || !["PENDING", "FAILED"].includes(target.status)) {
    return { success: false, error: "Această postare nu permite publicarea imediată." };
  }
  const result = await publishVariant(target, post.workspaceId, false);
  await recomputePostStatus(post.id);
  return result;
}

async function dispatchToPlatform(
  platform: Platform,
  params: { accessToken: string; externalId: string; content: string; mediaUrls: string[]; publishFormat?: "POST" | "STORY" | "REEL"; platformSettings?: Record<string, unknown> | null }
) {
  switch (platform) {
    case "FACEBOOK":
      return publishToFacebook({
        pageId: params.externalId,
        accessToken: params.accessToken,
        content: params.content,
        mediaUrls: params.mediaUrls,
        publishFormat: params.publishFormat,
      });

    case "INSTAGRAM":
      return publishToInstagram({
        igUserId: params.externalId,
        accessToken: params.accessToken,
        content: params.content,
        mediaUrls: params.mediaUrls,
        publishFormat: params.publishFormat,
      });

    case "TIKTOK":
      if (params.mediaUrls.length === 0) {
        return { success: false, error: "TikTok necesita un video" };
      }
      return publishToTikTok({
        accessToken: params.accessToken,
        videoUrl: params.mediaUrls[0],
        caption: params.content,
        settings: params.platformSettings ?? undefined,
      });

    case "GOOGLE_BUSINESS":
      return publishToGoogleBusiness({
        locationName: params.externalId,
        accessToken: params.accessToken,
        content: params.content,
        mediaUrls: params.mediaUrls,
      });

    default:
      return { success: false, error: `Platforma necunoscuta: ${platform}` };
  }
}

async function recomputePostStatus(postId: string) {
  const variants = await prisma.postVariant.findMany({ where: { postId } });
  if (!variants.length) return;

  if (variants.some(v => v.status === "PUBLISHING")) return;
  if (variants.some(v => v.status === "PENDING")) {
    await prisma.post.updateMany({
      where: { id: postId, status: "PUBLISHING" },
      data: { status: "SCHEDULED" },
    });
    return;
  }

  const allPublished = variants.every((v) => v.status === "PUBLISHED");
  const allFailed = variants.every((v) => v.status === "FAILED");

  const status = allPublished ? "PUBLISHED" : allFailed ? "FAILED" : "PARTIALLY_PUBLISHED";
  // A finished manual retry can race deletion of the local published history
  // after reading its variants. A deleted post has no status left to recompute.
  await prisma.post.updateMany({ where: { id: postId }, data: { status } });
}
