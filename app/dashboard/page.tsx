import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace } from "@/lib/session";
import { BroadcastTimeline, TimelineVariant } from "@/app/components/timeline/broadcast-timeline";
import { StatCard, StatIconLink, StatIconClock, StatIconCheck, StatIconWarning } from "@/app/components/ui/stat-card";
import { RecentPostsList } from "@/app/components/dashboard/recent-posts-list";
import { MiniWeekCalendar } from "@/app/components/dashboard/mini-week-calendar";
import { CalendarView, type CalendarPost } from "@/app/components/calendar/calendar-view";
import { PageHeader } from "@/app/components/ui/page-header";
import { PlatformKey } from "@/lib/platform-meta";
import { editorialCalendarRange, isCalendarViewMode, parseCalendarDate, type CalendarViewMode } from "@/lib/editorial-calendar";
import { parseManualDraft } from "@/lib/manual-draft";
import { requiresReview } from "@/lib/editorial-format";
import type { PostPreviewData } from "@/app/components/posts/post-preview-link";

export const dynamic = "force-dynamic";

// Select only public-facing preview fields; account credentials never cross the client boundary.
const previewVariantSelect = {
  id: true, platform: true, publishFormat: true, content: true, mediaUrls: true, scheduledAt: true, publishedAt: true,
  account: { select: { accountName: true } },
} as const;

function postPreviewData(post: {
  id: string; title: string | null; status: string; scheduledAt: Date | null; manualDraft: unknown;
  variants: { id: string; platform: string; publishFormat: string; content: string; mediaUrls: string[]; scheduledAt: Date | null; publishedAt: Date | null; account: { accountName: string } }[];
}): PostPreviewData {
  return {
    id: post.id, title: post.title, status: post.status, scheduledAt: post.scheduledAt?.toISOString() ?? null,
    manualDraft: parseManualDraft(post.manualDraft),
    variants: post.variants.map(v => ({ id: v.id, platform: v.platform, publishFormat: v.publishFormat,
      content: v.content, mediaUrls: v.mediaUrls, accountName: v.account.accountName,
      scheduledAt: (v.publishedAt ?? v.scheduledAt)?.toISOString() ?? null })),
  };
}

async function loadEditorialPosts(workspaceId: string, view: CalendarViewMode, anchor: Date): Promise<CalendarPost[]> {
  const { start, end } = editorialCalendarRange(view, anchor);
  const posts = await prisma.post.findMany({
    where: { workspaceId, scheduledAt: { gte: start, lt: end } },
    select: {
      id: true, title: true, status: true, scheduledAt: true, updatedAt: true, manualDraft: true,
      campaignId: true, editorialApproval: true,
      variants: { select: previewVariantSelect },
    },
    orderBy: { scheduledAt: "asc" },
  });

  return posts.flatMap((post) => {
    if (!post.scheduledAt) return [];
    return [{
      id: post.id,
      title: post.title || post.variants[0]?.content.slice(0, 40) || "(fără titlu)",
      status: post.status,
      scheduledAt: post.scheduledAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
      approvalLocked: post.status === "SCHEDULED" && (!!post.editorialApproval || requiresReview(post.campaignId, post.variants)),
      previewUrl: post.status === "DRAFT" || !!post.editorialApproval
        ? post.variants[0]?.mediaUrls[0] ?? parseManualDraft(post.manualDraft)?.mediaUrls[0]
        : undefined,
      platforms: post.variants.map((variant) => variant.platform as PlatformKey),
      preview: postPreviewData(post),
    }];
  });
}

export default async function DashboardPage({ searchParams }: {
  searchParams: Promise<{ calendar?: string | string[]; date?: string | string[] }>;
}) {
  const [workspace, params] = await Promise.all([getActiveWorkspace(), searchParams]);
  if (!workspace) redirect("/login");
  const workspaceId = workspace.id;
  const now = new Date();
  const calendarView = isCalendarViewMode(params.calendar) ? params.calendar : null;
  const calendarAnchor = parseCalendarDate(params.date) ?? now;
  const { start: weekStart, end: weekEnd } = editorialCalendarRange("week", now);
  const editorialPosts = calendarView ? loadEditorialPosts(workspaceId, calendarView, calendarAnchor) : null;

  const [variants, recentPosts, accountsCount, weekPosts, fullCalendarPosts] = await Promise.all([
    // Filtram dupa "are o programare fie pe varianta, fie pe postarea
    // parinte" - PostVariant.scheduledAt e populat DOAR cand userul alege
    // manual o ora diferita per-platforma in Composer; in fluxul normal (o
    // singura ora, pentru toate platformele), ora reala sta pe Post.scheduledAt.
    prisma.postVariant.findMany({
      where: {
        // Datele de pe ciorne sunt doar propuneri în calendarul editorial.
        post: { workspaceId, status: { not: "DRAFT" } },
        OR: [{ scheduledAt: { not: null } }, { post: { scheduledAt: { not: null } } }],
      },
      include: { post: { select: { id: true, status: true, scheduledAt: true } } },
      orderBy: { scheduledAt: "asc" },
      take: 200,
    }),
    prisma.post.findMany({
      where: { workspaceId },
      take: 8,
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, status: true, scheduledAt: true, manualDraft: true,
        variants: { select: previewVariantSelect } },
    }),
    prisma.connectedAccount.count({ where: { isActive: true, workspaceId } }),
    // Postarile saptamanii curente (Luni-Duminica), pentru mini-calendarul de pe Timeline.
    prisma.post.findMany({
      where: { workspaceId, scheduledAt: { gte: weekStart, lt: weekEnd } },
      select: {
        id: true, title: true, status: true, scheduledAt: true, manualDraft: true,
        variants: { select: previewVariantSelect },
      },
      orderBy: { scheduledAt: "asc" },
    }),
    editorialPosts,
  ]);

  // Ora efectiva: override-ul per-platforma daca exista, altfel ora globala a postarii.
  function effectiveScheduledAt(v: (typeof variants)[number]): Date | null {
    return v.scheduledAt ?? v.post.scheduledAt ?? null;
  }

  const timelineData: TimelineVariant[] = variants.map((v) => ({
    id: v.id,
    postId: v.post.id,
    postStatus: v.post.status,
    platform: v.platform as PlatformKey,
    status: v.status,
    scheduledAt: effectiveScheduledAt(v)?.toISOString() ?? null,
    content: v.content,
    publishFormat: v.publishFormat,
    mediaUrls: v.mediaUrls,
  }));

  const scheduledCount = variants.filter((v) => v.status === "PENDING").length;
  const publishedThisWeek = variants.filter(
    (v) => v.status === "PUBLISHED" && v.publishedAt && v.publishedAt > new Date(Date.now() - 7 * 86400000)
  ).length;
  const failedCount = variants.filter((v) => v.status === "FAILED").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Timeline"
        description="Tot ce se publică, pe toate platformele, dintr-o privire."
        actions={
          <Link
            href="/dashboard/compose"
            className="hidden lg:inline-flex rounded-xl bg-signal hover:bg-signal-bright active:scale-[0.98] transition-all duration-150 shadow-floating text-white text-sm font-medium px-4 py-2.5"
          >
            + Postare nouă
          </Link>
        }
      />

      {accountsCount === 0 && (
        <div className="rounded-2xl border border-signal/30 bg-signal-soft px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-mist-100">
              Conectează primul tău cont ca să poți publica
            </p>
            <p className="text-sm text-mist-500 mt-0.5">
              Facebook, Instagram, TikTok sau Google Business — durează un minut.
            </p>
          </div>
          <Link
            href="/dashboard/accounts"
            className="shrink-0 rounded-xl bg-signal hover:bg-signal-bright transition-colors text-white text-sm font-medium px-4 py-2.5"
          >
            Conectează un cont
          </Link>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
        <StatCard label="Conturi conectate" value={String(accountsCount)} icon={<StatIconLink />} />
        <StatCard label="Programate" value={String(scheduledCount)} accent="signal" icon={<StatIconClock />} />
        <StatCard label="Publicate (7 zile)" value={String(publishedThisWeek)} accent="success" icon={<StatIconCheck />} />
        <StatCard
          label="Eșuate"
          value={String(failedCount)}
          accent={failedCount > 0 ? "error" : "signal"}
          icon={<StatIconWarning />}
        />
      </div>

      <BroadcastTimeline variants={timelineData} />

      <MiniWeekCalendar
        editorialCalendar={calendarView && fullCalendarPosts && (
          <CalendarView viewMode={calendarView} anchorDate={calendarAnchor.toISOString()} posts={fullCalendarPosts} />
        )}
        posts={weekPosts
          .filter((p) => p.scheduledAt)
          .map((p) => ({
            id: p.id,
            title: p.title || p.variants[0]?.content.slice(0, 40) || "(fără titlu)",
            status: p.status,
            scheduledAt: p.scheduledAt!.toISOString(),
            platforms: p.variants.map((v) => v.platform as PlatformKey),
            preview: postPreviewData(p),
          }))}
      />

      <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card">
        <div className="px-5 py-4 border-b border-ink-700">
          <h2 className="font-display font-semibold text-base">Postări recente</h2>
        </div>
        <div className="divide-y divide-ink-700">
          <RecentPostsList
            posts={recentPosts.map(postPreviewData)}
            accountsCount={accountsCount}
          />
        </div>
      </div>
    </div>
  );
}
