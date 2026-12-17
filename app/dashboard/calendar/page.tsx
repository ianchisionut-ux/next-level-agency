import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { ensureInternalCalendarSchema } from "@/lib/internal-calendar-schema";
import { getActiveWorkspace, getCurrentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { PageHeader } from "@/app/components/ui/page-header";
import { InternalTeamCalendar } from "@/app/components/calendar/internal-team-calendar";
import { GoogleCalendarControls } from "@/app/components/calendar/google-calendar-controls";
import { isGoogleCalendarConfigured } from "@/lib/google-calendar";
import { calendarDateKey, editorialCalendarHref, isCalendarViewMode, parseCalendarDate } from "@/lib/editorial-calendar";

export const dynamic = "force-dynamic";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string | string[];
    date?: string | string[];
    month?: string | string[];
    googleConnected?: string;
    googleImported?: string;
    googleError?: string;
  }>;
}) {
  const { view, date, month, googleConnected, googleImported, googleError } = await searchParams;
  const [workspace, user] = await Promise.all([getActiveWorkspace(), getCurrentUser()]);
  if (!workspace || !user) redirect("/login");

  const dateAnchor = parseCalendarDate(date);
  const monthAnchor = typeof month === "string" ? parseCalendarDate(`${month}-01`) : undefined;
  const legacyView = isCalendarViewMode(view) ? view : monthAnchor ? "month" : null;
  if (legacyView) {
    const anchor = dateAnchor ?? monthAnchor;
    redirect(`${editorialCalendarHref(legacyView, anchor && calendarDateKey(anchor))}#editorial`);
  }

  const anchor = dateAnchor ?? new Date();
  const rangeStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  rangeStart.setDate(rangeStart.getDate() - 7);
  const rangeEnd = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  rangeEnd.setDate(rangeEnd.getDate() + 7);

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
  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar intern"
        description="Planificare comună pentru echipă, cu mod Personal pentru notițele, programările și deadline-urile tale private."
        actions={(
          <Link id="editorial" href={`${editorialCalendarHref("week")}#editorial`} className="text-sm font-medium text-signal-bright hover:underline">
            Calendar editorial în Timeline
          </Link>
        )}
      />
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
    </div>
  );
}
