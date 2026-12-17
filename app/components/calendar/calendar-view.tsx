"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { StatusBadge } from "@/app/components/ui/status-badge";
import { useDashboardAnchor } from "@/app/components/ui/use-dashboard-anchor";
import { PlatformKey } from "@/lib/platform-meta";
import { DraftThumbnail } from "./draft-thumbnail";
import { calendarDateKey as dateKey, editorialCalendarHref, startOfCalendarWeek as startOfWeek, type CalendarViewMode } from "@/lib/editorial-calendar";
import { PostPreviewLink, type PostPreviewData } from "@/app/components/posts/post-preview-link";

export interface CalendarPost {
  id: string;
  title: string;
  status: string;
  scheduledAt: string;
  updatedAt: string;
  previewUrl?: string;
  approvalLocked?: boolean;
  platforms: PlatformKey[];
  preview: PostPreviewData;
}


const DAY_LABELS = ["Lu", "Ma", "Mi", "Jo", "Vi", "Sâ", "Du"];
const DAY_LABELS_LONG = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];
const MONTH_LABELS = [
  "Ianuarie", "Februarie", "Martie", "Aprilie", "Mai", "Iunie",
  "Iulie", "August", "Septembrie", "Octombrie", "Noiembrie", "Decembrie",
];

function buildMonthGrid(year: number, month: number): Date[] {
  const firstOfMonth = new Date(year, month - 1, 1);
  const lastOfMonth = new Date(year, month, 0);

  const firstWeekday = (firstOfMonth.getDay() + 6) % 7; // 0 = Luni
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(gridStart.getDate() - firstWeekday);

  const lastWeekday = (lastOfMonth.getDay() + 6) % 7;
  const gridEnd = new Date(lastOfMonth);
  gridEnd.setDate(gridEnd.getDate() + (6 - lastWeekday));

  const days: Date[] = [];
  const cursor = new Date(gridStart);
  while (cursor <= gridEnd) {
    days.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

function buildWeekGrid(anchor: Date): Date[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest" });
}

const STATUS_DOT: Record<string, string> = {
  DRAFT: "bg-mist-500",
  SCHEDULED: "bg-signal",
  PUBLISHING: "bg-state-warning",
  PUBLISHED: "bg-state-success",
  FAILED: "bg-state-error",
  PARTIALLY_PUBLISHED: "bg-state-warning",
};

export function CalendarView({
  viewMode,
  anchorDate,
  posts,
}: {
  viewMode: CalendarViewMode;
  anchorDate: string;
  posts: CalendarPost[];
}) {
  const router = useRouter();
  useDashboardAnchor("editorial");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const anchor = new Date(anchorDate);
  const today = dateKey(new Date());

  const postsByDay = new Map<string, CalendarPost[]>();
  for (const post of posts) {
    const key = dateKey(new Date(post.scheduledAt));
    const list = postsByDay.get(key) ?? [];
    list.push(post);
    postsByDay.set(key, list);
  }

  function navigate(mode: CalendarViewMode, date: Date) {
    router.push(editorialCalendarHref(mode, dateKey(date)), { scroll: false });
  }

  function shiftAnchor(delta: number) {
    const d = new Date(anchor);
    if (viewMode === "day") d.setDate(d.getDate() + delta);
    else if (viewMode === "week") d.setDate(d.getDate() + delta * 7);
    else d.setMonth(d.getMonth() + delta, 1);
    navigate(viewMode, d);
  }

  async function reschedulePost(post: CalendarPost, newDate: Date) {
    const original = new Date(post.scheduledAt);
    const target = new Date(newDate);
    target.setHours(original.getHours(), original.getMinutes(), 0, 0);

    if (!canMove(post) || dateKey(original) === dateKey(target)) return;
    setError(null);

    try {
      const res = await fetch(`/api/posts/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduledAt: target.toISOString(),
          expectedStatus: post.status,
          expectedUpdatedAt: post.updatedAt,
        }),
      });
      const data = await res.json();
      router.refresh();
      if (!res.ok) throw new Error(data.error || "Nu am putut modifica data.");
      if (post.status === "DRAFT" && data.post?.status !== "DRAFT") {
        throw new Error("Starea postării s-a schimbat. Verifică detaliile înainte de a continua.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nu am putut modifica data.");
    }
  }

  async function handleDrop(day: Date) {
    setDragOverDay(null);
    if (!draggingId) return;
    const post = posts.find((p) => p.id === draggingId);
    setDraggingId(null);
    if (!post) return;
    await reschedulePost(post, day);
  }

  const headerLabel =
    viewMode === "day"
      ? `${DAY_LABELS_LONG[(anchor.getDay() + 6) % 7]}, ${anchor.getDate()} ${MONTH_LABELS[anchor.getMonth()]} ${anchor.getFullYear()}`
      : viewMode === "week"
        ? (() => {
            const start = startOfWeek(anchor);
            const end = new Date(start);
            end.setDate(end.getDate() + 6);
            const sameMonth = start.getMonth() === end.getMonth();
            return sameMonth
              ? `${start.getDate()}–${end.getDate()} ${MONTH_LABELS[start.getMonth()]} ${start.getFullYear()}`
              : `${start.getDate()} ${MONTH_LABELS[start.getMonth()]} – ${end.getDate()} ${MONTH_LABELS[end.getMonth()]} ${end.getFullYear()}`;
          })()
        : `${MONTH_LABELS[anchor.getMonth()]} ${anchor.getFullYear()}`;

  const prevLabel = viewMode === "day" ? "← Ziua trecută" : viewMode === "week" ? "← Săptămâna trecută" : "← Luna trecută";
  const nextLabel = viewMode === "day" ? "Ziua următoare →" : viewMode === "week" ? "Săptămâna următoare →" : "Luna viitoare →";
  const days = viewMode === "month"
    ? buildMonthGrid(anchor.getFullYear(), anchor.getMonth() + 1)
    : viewMode === "week" ? buildWeekGrid(anchor) : [anchor];
  const activeDays = days.filter((d) => postsByDay.has(dateKey(d)));
  const listDays = activeDays.filter((d) => viewMode !== "month" || d.getMonth() === anchor.getMonth());

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg font-semibold" aria-live="polite">{headerLabel}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-ink-700 bg-ink-800 p-1">
            {(["month", "week", "day"] as CalendarViewMode[]).map((m) => (
              <button
                key={m}
                aria-pressed={viewMode === m}
                onClick={() => navigate(m, anchor)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === m ? "bg-signal text-white" : "text-mist-500 hover:bg-ink-700 hover:text-mist-100"
                }`}
              >
                {m === "month" ? "Lună" : m === "week" ? "Săptămână" : "Zi"}
              </button>
            ))}
          </div>
          <button aria-label={prevLabel}
            onClick={() => shiftAnchor(-1)}
            className="rounded-lg border border-ink-600 hover:border-ink-500 px-3 py-1.5 text-sm text-mist-100 transition-colors"
          >
            <span className="sm:hidden">←</span><span className="hidden sm:inline">{prevLabel}</span>
          </button>
          <button
            onClick={() => navigate(viewMode, new Date())}
            className="rounded-lg border border-ink-600 hover:border-ink-500 px-3 py-1.5 text-sm text-mist-100 transition-colors"
          >
            Azi
          </button>
          <button aria-label={nextLabel}
            onClick={() => shiftAnchor(1)}
            className="rounded-lg border border-ink-600 hover:border-ink-500 px-3 py-1.5 text-sm text-mist-100 transition-colors"
          >
            <span className="sm:hidden">→</span><span className="hidden sm:inline">{nextLabel}</span>
          </button>
        </div>
      </div>

      {activeDays.some((day) => postsByDay.get(dateKey(day))?.some((p) => p.status === "DRAFT")) && (
        <p className="rounded-xl border border-signal/20 bg-signal-soft px-4 py-3 text-sm text-mist-300">
          <strong className="text-mist-100">Ciornele au date propuse.</strong> Poți modifica data fără să activezi publicarea automată.
        </p>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-state-error/30 bg-state-error/10 px-4 py-2.5 text-sm text-state-error">
          {error}
        </div>
      )}

      {viewMode === "day" ? <DayList posts={postsByDay.get(dateKey(anchor)) ?? []} /> : (
        <>
          <div className="hidden xl:block">
            <CalendarGrid
              days={days}
              anchor={anchor}
              postsByDay={postsByDay}
              today={today}
              draggingId={draggingId}
              dragOverDay={dragOverDay}
              setDraggingId={setDraggingId}
              setDragOverDay={setDragOverDay}
              onDrop={handleDrop}
            />
            <p className="mt-3 text-xs text-mist-500">
              Poți muta o ciornă sau o postare programată pe altă zi. Ora rămâne aceeași.
            </p>
          </div>
          <div className="space-y-4 xl:hidden">
            {listDays.length === 0 && <p className="text-sm text-mist-500">Nicio postare în această perioadă.</p>}
            {listDays.map((day) => (
              <section key={dateKey(day)}>
                <h3 className="mb-1.5 text-sm font-medium text-mist-300">
                  {day.toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "long" })}
                </h3>
                <DayList posts={postsByDay.get(dateKey(day)) ?? []} />
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

interface GridProps {
  days: Date[];
  anchor: Date;
  postsByDay: Map<string, CalendarPost[]>;
  today: string;
  draggingId: string | null;
  dragOverDay: string | null;
  setDraggingId: (id: string | null) => void;
  setDragOverDay: (key: string | null) => void;
  onDrop: (day: Date) => void;
}

function canMove(post: CalendarPost) {
  return post.status === "DRAFT" || (post.status === "SCHEDULED" && !post.approvalLocked);
}

function DayCard({ post, draggingId, setDraggingId }: { post: CalendarPost; draggingId: string | null; setDraggingId: (id: string | null) => void }) {
  const draft = post.status === "DRAFT";
  return (
    <PostPreviewLink
      post={post.preview}
      tile
      draggable={canMove(post)}
      onDragStart={() => setDraggingId(post.id)}
      onDragEnd={() => setDraggingId(null)}
      className={`block rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-xs text-mist-300 hover:border-signal transition-colors ${
        draft ? "border-dashed" : ""
      } ${canMove(post) ? "cursor-grab active:cursor-grabbing" : ""} ${
        draggingId === post.id ? "opacity-40" : ""
      }`}
    >
      <span className="mb-1 flex flex-wrap items-center gap-1 text-[11px]">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[post.status] ?? "bg-mist-500"}`} />
        {draft && <span className="font-semibold">Ciornă</span>}
        {post.approvalLocked && <span className="font-semibold">Aprobată</span>}
        <time dateTime={post.scheduledAt} className="font-mono">{formatTime(new Date(post.scheduledAt))}</time>
        {post.platforms.map((platform, i) => <PlatformIcon key={i} platform={platform} size={11} />)}
      </span>
      <DraftThumbnail url={post.previewUrl} large />
      <span className="line-clamp-2 break-words text-mist-100">{post.title}</span>
    </PostPreviewLink>
  );
}

function CalendarGrid({ days, anchor, postsByDay, today, draggingId, dragOverDay, setDraggingId, setDragOverDay, onDrop }: GridProps) {
  const week = days.length === 7;

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card overflow-hidden">
      <div className="grid grid-cols-7 border-b border-ink-700">
        {DAY_LABELS.map((label) => (
          <div key={label} className="px-2 py-2.5 text-center text-xs font-semibold text-mist-500 uppercase">
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7">
        {days.map((day) => {
          const key = dateKey(day);
          const isCurrentMonth = week || day.getMonth() === anchor.getMonth();
          const isToday = key === today;
          const dayPosts = postsByDay.get(key) ?? [];
          const isDragOver = dragOverDay === key;

          return (
            <div
              key={key}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverDay(key);
              }}
              onDragLeave={() => setDragOverDay(null)}
              onDrop={(e) => {
                e.preventDefault();
                onDrop(day);
              }}
              className={`${week ? "min-h-[420px]" : "min-h-[130px]"} border-b border-r border-ink-700 p-1.5 sm:p-2 transition-colors ${
                isCurrentMonth ? "bg-transparent" : "bg-ink-900/40"
              } ${isDragOver ? "bg-signal-soft" : ""}`}
            >
              <span
                className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-mono ${
                  isToday
                    ? "bg-signal text-white font-semibold"
                    : isCurrentMonth
                      ? "text-mist-300"
                      : "text-mist-700"
                }`}
              >
                {day.getDate()}
              </span>

              <div className="mt-1 space-y-1">
                {(week ? dayPosts : dayPosts.slice(0, 5)).map((post) => (
                  <DayCard key={post.id} post={post} draggingId={draggingId} setDraggingId={setDraggingId} />
                ))}
                {!week && dayPosts.length > 5 && (
                  <Link href={editorialCalendarHref("day", key)} scroll={false} className="text-xs text-signal-bright hover:underline">+{dayPosts.length - 5} mai multe</Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DayList({ posts }: { posts: CalendarPost[] }) {
  const sorted = [...posts].sort(
    (a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()
  );

  if (sorted.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-ink-700 bg-ink-800 p-10 text-center">
        <p className="text-sm text-mist-500">Nicio postare în această zi.</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card divide-y divide-ink-700">
      {sorted.map((post) => (
        <PostPreviewLink
          key={post.id}
          post={post.preview}
          className="flex flex-wrap items-center gap-2 sm:gap-4 px-4 py-3 hover:bg-ink-900/50 transition-colors"
        >
          <time dateTime={post.scheduledAt} className="shrink-0 font-mono text-sm text-mist-300">
            {formatTime(new Date(post.scheduledAt))}
          </time>
          <div className="flex items-center gap-1.5 shrink-0">
            {post.platforms.map((p, i) => (
              <PlatformIcon key={i} platform={p} size={15} />
            ))}
          </div>
          <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1 flex items-center gap-3 min-w-0">
            <DraftThumbnail url={post.previewUrl} />
            <p className="min-w-0 break-words text-sm text-mist-100">{post.title}</p>
          </div>
          <StatusBadge status={post.status} />
        </PostPreviewLink>
      ))}
    </div>
  );
}
