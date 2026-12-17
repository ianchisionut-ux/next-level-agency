"use client";

import { useMemo } from "react";
import { PostPreviewLink } from "@/app/components/posts/post-preview-link";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PLATFORM_META, PlatformKey } from "@/lib/platform-meta";

export interface TimelineVariant {
  id: string;
  postId: string;
  postStatus: string;
  platform: PlatformKey;
  status: string;
  scheduledAt: string | null; // ISO
  content: string;
  publishFormat?: string;
  mediaUrls?: string[];
}

interface Props {
  variants: TimelineVariant[];
}

const DAY_COUNT = 7;
const HOUR_START = 6;
const HOUR_END = 23;
const PLOT_HEIGHT = 248;
const PLOT_INSET = 8;
const MARKER_SIZE = 24;
const MARKER_TRAVEL = PLOT_HEIGHT - 2 * PLOT_INSET - MARKER_SIZE;

function layoutMarkers(items: TimelineVariant[]) {
  const result = new Map<string, { top: number; lane: number; lanes: number }>();
  const sorted = items.map(item => {
    const date = new Date(item.scheduledAt!);
    const hour = Math.min(Math.max(date.getHours() + date.getMinutes() / 60, HOUR_START), HOUR_END);
    return { id: item.id, top: PLOT_INSET + MARKER_TRAVEL * ((hour - HOUR_START) / (HOUR_END - HOUR_START)) };
  }).sort((a, b) => a.top - b.top || a.id.localeCompare(b.id));
  let group: typeof sorted = [];
  let groupEnd = -Infinity;
  function flush() {
    const ends: number[] = [];
    const placed = group.map(item => {
      let lane = ends.findIndex(end => end <= item.top);
      if (lane < 0) lane = ends.length;
      ends[lane] = item.top + MARKER_SIZE + 4;
      return { ...item, lane };
    });
    for (const item of placed) result.set(item.id, { top: item.top, lane: item.lane, lanes: ends.length });
    group = [];
  }
  for (const item of sorted) {
    if (item.top >= groupEnd && group.length) flush();
    group.push(item);
    groupEnd = item.top + MARKER_SIZE + 4;
  }
  flush();
  return result;
}

export function BroadcastTimeline({ variants }: Props) {
  const days = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Array.from({ length: DAY_COUNT }, (_, i) => {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, TimelineVariant[]>();
    for (const day of days) map.set(day.toDateString(), []);
    for (const v of variants) {
      if (!v.scheduledAt) continue;
      const d = new Date(v.scheduledAt);
      const key = d.toDateString();
      if (map.has(key)) map.get(key)!.push(v);
    }
    return map;
  }, [variants, days]);

  const hasAnyItem = Array.from(grouped.values()).some((items) => items.length > 0);

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card overflow-hidden">
      <div className="px-4 py-3 border-b border-ink-700 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display font-semibold text-base">Ce se publică următoarele 7 zile</h2>
          <p className="text-xs text-mist-500 mt-0.5">Fiecare punct e o postare programată pe o platformă</p>
        </div>
        <Legend />
      </div>

      {!hasAnyItem ? (
        <div className="px-5 py-8 text-center">
          <p className="text-sm text-mist-500">Nimic programat în următoarele 7 zile.</p>
        </div>
      ) : (
        <div data-timeline-plot className="overflow-x-auto overflow-y-hidden">
          <div className="min-w-[900px]">
            {/* header cu zile */}
            <div className="grid grid-cols-7 border-b border-ink-700">
              {days.map((day, i) => (
                <div key={i} className="px-3 py-2 text-center border-l border-ink-700 first:border-l-0">
                  <div className="text-xs text-mist-500 uppercase tracking-wide">
                    {day.toLocaleDateString("ro-RO", { weekday: "short" })}
                  </div>
                  <div className="text-sm font-medium font-mono">{day.getDate()}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7" style={{ minHeight: PLOT_HEIGHT }}>
              {days.map((day, i) => {
                const items = grouped.get(day.toDateString()) ?? [];
                const markerLayout = layoutMarkers(items);
                return (
                  <div key={i} className="grid min-w-0 grid-cols-1 border-l border-ink-700 first:border-l-0">
                    {items.map((item) => {
                      const date = new Date(item.scheduledAt!);
                      const marker = markerLayout.get(item.id)!;
                      const time = date.toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" });
                      const meta = PLATFORM_META[item.platform];
                      const markerId = `timeline-marker-${item.id}`;

                      return (
                        <div
                          key={item.id}
                          className="pointer-events-none col-start-1 row-start-1 flex min-w-0 flex-col items-center self-start"
                          style={{ marginTop: marker.top, width: `${100 / marker.lanes}%`, marginLeft: `${100 * marker.lane / marker.lanes}%` }}
                        >
                          <PostPreviewLink
                            marker={{ id: markerId, label: `${meta.label}, ${time}${item.content ? `: ${item.content.slice(0, 80)}` : ""}` }}
                            post={{
                              id: item.postId, title: null, status: item.postStatus, scheduledAt: item.scheduledAt,
                              variants: [{ id: item.id, platform: item.platform, publishFormat: item.publishFormat ?? "POST",
                                content: item.content, mediaUrls: item.mediaUrls ?? [], accountName: "" }],
                            }}
                            className="group pointer-events-auto grid h-6 w-full max-w-6 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-signal"
                          >
                            <span
                              className="h-3 w-3 rounded-full ring-2 ring-ink-800 transition-transform group-aria-expanded:scale-150"
                              style={{
                                background: meta.color,
                                opacity: item.status === "FAILED" ? 0.5 : 1,
                                maxWidth: "100%",
                              }}
                            />
                          </PostPreviewLink>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Legend() {
  const entries = Object.entries(PLATFORM_META) as [PlatformKey, (typeof PLATFORM_META)[PlatformKey]][];
  return (
    <div className="flex items-center gap-3">
      {entries.map(([key, meta]) => (
        <div key={key} className="flex items-center gap-1.5">
          <PlatformIcon platform={key} size={14} />
          <span className="text-xs text-mist-500">{meta.short}</span>
        </div>
      ))}
    </div>
  );
}
