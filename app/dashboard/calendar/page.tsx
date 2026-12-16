import { prisma } from "@/lib/prisma";
import { ensureInternalCalendarSchema } from "@/lib/internal-calendar-schema";
import { getActiveWorkspace, getCurrentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { PageHeader } from "@/app/components/ui/page-header";
import { CalendarView, CalendarViewMode } from "@/app/components/calendar/calendar-view";
import { PlatformKey } from "@/lib/platform-meta";
import { InternalTeamCalendar } from "@/app/components/calendar/internal-team-calendar";
import { GoogleCalendarControls } from "@/app/components/calendar/google-calendar-controls";
import { isGoogleCalendarConfigured } from "@/lib/google-calendar";
import { parseManualDraft } from "@/lib/manual-draft";
import { requiresReview } from "@/lib/editorial-format";

export const dynamic = "force-dynamic";

function parseDateParam(d?: string): Date {
  if (d) {
    const parsed = new Date(`${d}T00:00:00`);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

// Luni = inceputul saptamanii, indiferent de setarile locale ale browserului.
function startOfWeek(d: Date): Date {
  const date = new Date(d);
  const day = (date.getDay() + 6) % 7; // 0 = Luni
  date.setDate(date.getDate() - day);
  date.setHours(0, 0, 0, 0);
  return date;
}

const VIEW_DESCRIPTIONS: Record<CalendarViewMode, string> = {
  month: "Deschide o postare pentru a verifica textul și materialele pentru fiecare platformă.",
  week: "Vezi postările săptămânii și deschide-le pentru verificare.",
  day: "Postările zilei, în ordine cronologică.",
};

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    date?: string;
    month?: string;
    googleConnected?: string;
    googleImported?: string;
    googleError?: string;
  }>;
}) {
  const { view, date, month, googleConnected, googleImported, googleError } = await searchParams;
  const [workspace, user] = await Promise.all([getActiveWorkspace(), getCurrentUser()]);
  if (!workspace || !user) redirect("/login");

  const viewMode: CalendarViewMode = view === "week" || view === "day" ? view : "month";

  // Compatibilitate cu link-uri vechi ("?month=YYYY-MM") - daca vine asa,
  // il folosim ca data ancora pentru prima zi a lunii respective.
  const anchor = date
    ? parseDateParam(date)
    : month
      ? new Date(`${month}-01T00:00:00`)
      : new Date();

  let rangeStart: Date;
  let rangeEnd: Date;

  if (viewMode === "day") {
    rangeStart = new Date(anchor);
    rangeStart.setHours(0, 0, 0, 0);
    rangeEnd = new Date(anchor);
    rangeEnd.setHours(23, 59, 59, 999);
  } else if (viewMode === "week") {
    rangeStart = startOfWeek(anchor);
    rangeEnd = new Date(rangeStart);
    rangeEnd.setDate(rangeEnd.getDate() + 6);
    rangeEnd.setHours(23, 59, 59, 999);
  } else {
    const year = anchor.getFullYear();
    const monthNum = anchor.getMonth() + 1;
    // Randam o grila completa de saptamani (poate include cateva zile din
    // luna anterioara/urmatoare) - de aceea luam un interval usor mai larg.
    rangeStart = new Date(year, monthNum - 1, 1);
    rangeStart.setDate(rangeStart.getDate() - 7);
    rangeEnd = new Date(year, monthNum, 0);
    rangeEnd.setDate(rangeEnd.getDate() + 7);
  }

  const posts = await prisma.post.findMany({
    where: {
      workspaceId: workspace.id,
      scheduledAt: { gte: rangeStart, lte: rangeEnd },
    },
    select: {
      id: true, title: true, status: true, scheduledAt: true, updatedAt: true, manualDraft: true,
      campaignId: true, editorialApproval: true,
      variants: { select: { platform: true, publishFormat: true, content: true, mediaUrls: true } },
    },
    orderBy: { scheduledAt: "asc" },
  });

  await ensureInternalCalendarSchema();
  const [internalItems, memberships, googleCalendar] = await Promise.all([
    prisma.internalCalendarItem.findMany({
      where: {
        workspaceId: workspace.id,
        startAt: { gte: rangeStart, lte: rangeEnd },
        OR: [
          { visibility: "TEAM" },
          { visibility: "PERSONAL", authorId: user.userId },
        ],
      },
      include: { author: { select: { id: true, name: true } }, assignee: { select: { id: true, name: true } } },
      orderBy: [{ startAt: "asc" }, { createdAt: "asc" }],
    }),
    prisma.workspaceMember.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { id: true, name: true } } },
      orderBy: { joinedAt: "asc" },
    }),
    prisma.googleCalendarConnection.findUnique({ where: { userId: user.userId } }),
  ]);
  const calendarPosts = posts
    .filter((p) => p.scheduledAt)
    .map((p) => ({
      id: p.id,
      title: p.title || p.variants[0]?.content.slice(0, 40) || "(fără titlu)",
      status: p.status,
      scheduledAt: p.scheduledAt!.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      approvalLocked: p.status === "SCHEDULED" && (!!p.editorialApproval || requiresReview(p.campaignId, p.variants)),
      previewUrl: p.status === "DRAFT" || !!p.editorialApproval
        ? p.variants[0]?.mediaUrls[0] ?? parseManualDraft(p.manualDraft)?.mediaUrls[0]
        : undefined,
      platforms: p.variants.map((v) => v.platform as PlatformKey),
    }));

  return (
    <div className="space-y-6">
      <PageHeader title="Calendar intern & editorial" description="Planificare comună pentru echipă, cu mod Personal pentru notițele, programările și deadline-urile tale private." />
      <GoogleCalendarControls
        configured={isGoogleCalendarConfigured()}
        connected={Boolean(googleCalendar)}
        accountEmail={googleCalendar?.accountEmail ?? null}
        calendarId={googleCalendar?.calendarId ?? null}
        lastSyncedAt={googleCalendar?.lastSyncedAt?.toISOString() ?? null}
        connectedMessage={googleConnected}
        importedCount={googleImported}
        errorMessage={googleError}
      />
      <InternalTeamCalendar
        initialItems={internalItems.map((item) => ({ ...item, startAt: item.startAt.toISOString(), endAt: item.endAt?.toISOString() ?? null, createdAt: undefined, updatedAt: undefined }))}
        members={memberships.map((membership) => membership.user)}
        currentUserId={user.userId}
        anchorDate={anchor.toISOString()}
      />
      <div id="editorial" className="scroll-mt-14 lg:scroll-mt-0 border-t border-ink-700 pt-6">
        <h2 className="font-display text-lg font-semibold">Calendar editorial · {workspace.name}</h2>
        <p className="mt-1 text-sm text-mist-500">{VIEW_DESCRIPTIONS[viewMode]}</p>
      </div>
      <CalendarView viewMode={viewMode} anchorDate={anchor.toISOString()} posts={calendarPosts} />
    </div>
  );
}
