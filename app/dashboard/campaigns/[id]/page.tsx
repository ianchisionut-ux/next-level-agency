import { prisma } from "@/lib/prisma";
import { getCurrentUser, getActiveWorkspaceMember } from "@/lib/session";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PlatformKey } from "@/lib/platform-meta";
import { parseManualDraft } from "@/lib/manual-draft";
import { DraftThumbnail } from "@/app/components/calendar/draft-thumbnail";
import { editorialCalendarHref } from "@/lib/editorial-calendar";
import { DeletePostButton } from "@/app/components/posts/delete-post-button";
import { PostPreviewLink } from "@/app/components/posts/post-preview-link";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Ciornă",
  SCHEDULED: "Programată",
  PUBLISHING: "Se publică",
  PUBLISHED: "Publicată",
  FAILED: "Eșuată",
  PARTIALLY_PUBLISHED: "Parțial publicată",
};

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const member = await getActiveWorkspaceMember(user.userId);
  if (!member) redirect("/login");
  const workspace = member.workspace;
  const canDelete = member.role !== "VIEWER";

  // Ambele interogări se limitează la spațiul activ.
  const [campaign, posts] = await Promise.all([
    prisma.campaign.findUnique({ where: { id, workspaceId: workspace.id } }),
    prisma.post.findMany({
      where: { campaignId: id, workspaceId: workspace.id },
      select: {
        id: true, title: true, status: true, scheduledAt: true, manualDraft: true,
        variants: { select: { id: true, platform: true, publishFormat: true, content: true, mediaUrls: true, scheduledAt: true, publishedAt: true, insights: true, account: { select: { accountName: true } } } },
      },
      orderBy: [{ scheduledAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    }),
  ]);
  if (!campaign) notFound();

  const firstDraft = posts.find((post) => post.status === "DRAFT" && post.scheduledAt)?.scheduledAt;
  const calendarDate = firstDraft?.toLocaleDateString("sv-SE", { timeZone: "Europe/Bucharest" });
  const dateTime = new Intl.DateTimeFormat("ro-RO", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest",
  });

  let totalEngagement = 0;
  let totalImpressions = 0;
  for (const post of posts) {
    for (const variant of post.variants) {
      for (const insight of variant.insights) {
        totalEngagement += insight.likes + insight.comments + insight.shares + insight.saves;
        totalImpressions += insight.impressions;
      }
    }
  }
  const progressPct = campaign.goal ? Math.min(100, Math.round((totalEngagement / campaign.goal) * 100)) : null;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/campaigns" className="text-sm text-signal-bright hover:underline">
          ← Toate campaniile
        </Link>
        <div className="flex flex-col sm:flex-row gap-3 items-start justify-between mt-3">
          <div>
            <h1 className="font-display text-2xl font-semibold">{campaign.name}</h1>
            {campaign.description && <p className="text-sm text-mist-500 mt-1">{campaign.description}</p>}
            {(campaign.startDate || campaign.endDate) && (
              <p className="text-xs text-mist-500 mt-1">
                {campaign.startDate ? campaign.startDate.toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" }) : "…"}
                {" – "}
                {campaign.endDate ? campaign.endDate.toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" }) : "…"}
              </p>
            )}
          </div>
          <Link
            href={`/dashboard/compose?campaignId=${campaign.id}`}
            className="shrink-0 rounded-xl bg-signal hover:bg-signal-bright transition-colors text-white text-sm font-medium px-4 py-2.5"
          >
            + Postare în campanie
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card p-5">
          <p className="text-xs text-mist-500 uppercase tracking-wide">Postări</p>
          <p className="font-mono text-2xl font-semibold text-mist-100 mt-1">{posts.length}</p>
        </div>
        <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card p-5">
          <p className="text-xs text-mist-500 uppercase tracking-wide">Afișări totale</p>
          <p className="font-mono text-2xl font-semibold text-mist-100 mt-1">
            {totalImpressions.toLocaleString("ro-RO")}
          </p>
        </div>
        <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card p-5">
          <p className="text-xs text-mist-500 uppercase tracking-wide">Interacțiuni totale</p>
          <p className="font-mono text-2xl font-semibold text-signal-bright mt-1">
            {totalEngagement.toLocaleString("ro-RO")}
          </p>
        </div>
      </div>

      {campaign.goal && (
        <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card p-5">
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="text-mist-300">Progres spre obiectiv</span>
            <span className="font-mono text-signal-bright">{progressPct}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-ink-700 overflow-hidden">
            <div className="h-full rounded-full bg-signal" style={{ width: `${progressPct}%` }} />
          </div>
          <p className="text-xs text-mist-500 mt-2">
            {totalEngagement.toLocaleString("ro-RO")} din {campaign.goal.toLocaleString("ro-RO")} interacțiuni
          </p>
        </div>
      )}

      <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-ink-700">
          <div>
            <h2 className="font-display font-semibold text-base">Postările din campanie</h2>
            {calendarDate && (
              <p className="mt-1 text-sm text-mist-500">
                Ciornele nu se publică automat. Orele afișate sunt cele din România.
              </p>
            )}
          </div>
          {calendarDate && (
            <Link href={`${editorialCalendarHref("month", calendarDate)}#editorial`} className="text-sm font-medium text-signal-bright hover:underline">
              Deschide calendarul editorial →
            </Link>
          )}
        </div>
        {posts.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-mist-500">
            Nicio postare încă. Adaugă una din butonul „+ Postare în campanie" de mai sus.
          </p>
        ) : (
          <div className="divide-y divide-ink-700">
            {posts.map((post) => (
              <div
                key={post.id}
                className="flex flex-wrap items-center justify-between gap-x-3 px-3 sm:px-5 max-sm:flex-col max-sm:items-stretch hover:bg-ink-900/50 transition-colors"
              >
                <PostPreviewLink
                  post={{ id: post.id, title: post.title, status: post.status, scheduledAt: post.scheduledAt?.toISOString() ?? null,
                    manualDraft: parseManualDraft(post.manualDraft),
                    variants: post.variants.map(v => ({ id: v.id, platform: v.platform, publishFormat: v.publishFormat, content: v.content,
                      scheduledAt: (v.publishedAt ?? v.scheduledAt)?.toISOString() ?? null, mediaUrls: v.mediaUrls, accountName: v.account.accountName })) }}
                  className="flex min-w-0 flex-1 basis-64 items-center gap-3 py-4"
                >
                  {post.status === "DRAFT" && (
                    <DraftThumbnail url={post.variants[0]?.mediaUrls[0] ?? parseManualDraft(post.manualDraft)?.mediaUrls[0]} />
                  )}
                  <div className="hidden sm:flex shrink-0 -space-x-1.5 empty:hidden">
                    {post.variants.map((v) => (
                      <div
                        key={v.id}
                        className="h-6 w-6 rounded-full bg-ink-900 border border-ink-700 flex items-center justify-center"
                      >
                        <PlatformIcon platform={v.platform as PlatformKey} size={12} />
                      </div>
                    ))}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm text-mist-100 break-words">
                      {post.title || post.variants[0]?.content.slice(0, 60) || "(fără text)"}
                    </p>
                    {post.scheduledAt && (
                      <time className="mt-1 block text-xs text-mist-500" dateTime={post.scheduledAt.toISOString()}>
                        {post.status === "DRAFT" && "Data propusă · "}{dateTime.format(post.scheduledAt)}
                      </time>
                    )}
                  </div>
                </PostPreviewLink>
                <div className="flex shrink-0 items-center gap-2 py-2 max-sm:justify-between max-sm:pt-0">
                  <span className="rounded-full bg-ink-700 px-2.5 py-1 text-[11px] text-mist-300">
                    {STATUS_LABELS[post.status] ?? post.status}
                  </span>
                  {canDelete && post.status !== "PUBLISHING" && (
                    <DeletePostButton
                      postId={post.id}
                      title={post.title || post.variants[0]?.content.slice(0, 60) || "Postare fără titlu"}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
