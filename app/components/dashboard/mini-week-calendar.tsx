import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PlatformKey } from "@/lib/platform-meta";
import { calendarDateKey, editorialCalendarHref, startOfCalendarWeek } from "@/lib/editorial-calendar";
import { PostPreviewLink, type PostPreviewData } from "@/app/components/posts/post-preview-link";

export interface MiniWeekPost {
  id: string;
  title: string;
  status: string;
  scheduledAt: string;
  platforms: PlatformKey[];
  preview: PostPreviewData;
}

const DAY_LABELS = ["Lu", "Ma", "Mi", "Jo", "Vi", "Sâ", "Du"];

const STATUS_DOT: Record<string, string> = {
  DRAFT: "bg-mist-500",
  SCHEDULED: "bg-signal",
  PUBLISHING: "bg-state-warning",
  PUBLISHED: "bg-state-success",
  FAILED: "bg-state-error",
  PARTIALLY_PUBLISHED: "bg-state-warning",
};

export function MiniWeekCalendar({ posts, editorialCalendar }: {
  posts: MiniWeekPost[];
  editorialCalendar: ReactNode;
}) {
  const today = new Date();
  const weekStart = startOfCalendarWeek(today);
  const expanded = Boolean(editorialCalendar);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
  const todayKey = calendarDateKey(today);

  const postsByDay = new Map<string, MiniWeekPost[]>();
  for (const post of posts) {
    const key = calendarDateKey(new Date(post.scheduledAt));
    const list = postsByDay.get(key) ?? [];
    list.push(post);
    postsByDay.set(key, list);
  }

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-ink-700">
        <h2 className="font-display font-semibold text-base">Săptămâna aceasta</h2>
        <Link
          href={expanded ? "/dashboard" : editorialCalendarHref("month")}
          scroll={false}
          aria-expanded={expanded}
          aria-controls="editorial"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-signal-bright hover:bg-signal-soft focus-visible:outline-2 focus-visible:outline-signal"
        >
          {expanded ? "Restrânge calendarul" : "Calendar complet"}
          <ChevronDown size={16} aria-hidden="true" className={expanded ? "rotate-180" : undefined} />
        </Link>
      </div>

      <div className="grid grid-cols-[repeat(7,minmax(124px,1fr))] overflow-x-auto">
        {days.map((day, i) => {
          const key = calendarDateKey(day);
          const isToday = key === todayKey;
          const dayPosts = postsByDay.get(key) ?? [];

          return (
            <div key={key} className="border-l border-ink-700 first:border-l-0 p-2.5 min-h-[220px]">
              <div className="flex items-center gap-1.5 mb-2">
                <span className="text-xs text-mist-500 uppercase">{DAY_LABELS[i]}</span>
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-mono ${
                    isToday ? "bg-signal text-white font-semibold" : "text-mist-300"
                  }`}
                >
                  {day.getDate()}
                </span>
              </div>
              <div className="space-y-1.5">
                {dayPosts.slice(0, 5).map((post) => (
                  <PostPreviewLink
                    key={post.id}
                    tile
                    post={post.preview}
                    className="block rounded-md border border-ink-600 bg-ink-900 px-2 py-1.5 text-xs text-mist-300 hover:border-signal transition-colors"
                  >
                    <span className="flex flex-wrap items-center gap-1 text-[11px]">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[post.status] ?? "bg-mist-500"}`} />
                      {post.status === "DRAFT" && <span className="font-semibold">Ciornă</span>}
                      <time dateTime={post.scheduledAt}>{new Date(post.scheduledAt).toLocaleTimeString("ro-RO", {
                        hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest",
                      })}</time>
                      {post.platforms.map((platform, index) => <PlatformIcon key={index} platform={platform} size={11} />)}
                    </span>
                    <span className="mt-1 block truncate text-mist-100">{post.title}</span>
                  </PostPreviewLink>
                ))}
                {dayPosts.length > 5 && (
                  <p className="text-[10px] text-mist-500 pl-1">+{dayPosts.length - 5} mai multe</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <section id="editorial" hidden={!expanded} aria-labelledby="editorial-heading"
        className="scroll-mt-20 space-y-4 border-t border-ink-700 px-4 py-5 sm:px-5 lg:scroll-mt-6">
        {expanded && (
          <>
            <h2 id="editorial-heading" className="font-display text-lg font-semibold">Calendar editorial</h2>
            {editorialCalendar}
          </>
        )}
      </section>
    </div>
  );
}
