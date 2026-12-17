"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PLATFORM_META, PlatformKey } from "@/lib/platform-meta";
import { useToast } from "@/app/components/ui/toast";

export interface TimelineVariant {
  id: string;
  postId: string;
  postStatus: string;
  platform: PlatformKey;
  status: string;
  scheduledAt: string | null; // ISO
  content: string;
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

export function BroadcastTimeline({ variants }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const activePreview = selected ?? hovered;

  async function deletePost(postId: string) {
    if (!confirm("Sigur vrei să ștergi această postare din NextLevel? Dacă este deja publicată, va rămâne pe rețeaua socială.")) return;

    setDeletingPostId(postId);
    try {
      const response = await fetch(`/api/posts/${postId}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Postarea nu a putut fi ștearsă");
      setHovered(null);
      setSelected(null);
      toast.success("Postarea a fost ștearsă din Timeline.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Postarea nu a putut fi ștearsă");
    } finally {
      setDeletingPostId(null);
    }
  }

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
        <div className="overflow-x-auto overflow-y-hidden">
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
                return (
                  <div key={i} className="grid min-w-0 grid-cols-1 border-l border-ink-700 first:border-l-0">
                    {items.map((item) => {
                      const date = new Date(item.scheduledAt!);
                      const hour = date.getHours() + date.getMinutes() / 60;
                      const clamped = Math.min(Math.max(hour, HOUR_START), HOUR_END);
                      const markerTop = PLOT_INSET + MARKER_TRAVEL * ((clamped - HOUR_START) / (HOUR_END - HOUR_START));
                      const time = date.toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" });
                      const meta = PLATFORM_META[item.platform];
                      const expanded = activePreview === item.id;
                      const markerId = `timeline-marker-${item.id}`;
                      const previewId = `timeline-preview-${item.id}`;

                      return (
                        <div
                          key={item.id}
                          className={`pointer-events-none col-start-1 row-start-1 flex min-w-0 flex-col items-center self-start ${expanded ? "z-10" : ""}`}
                          style={{ marginTop: markerTop }}
                          onPointerEnter={(event) => {
                            if (event.pointerType === "mouse") setHovered(item.id);
                          }}
                          onPointerLeave={() => setHovered((current) => current === item.id ? null : current)}
                          onBlur={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget)) {
                              setSelected((current) => current === item.id ? null : current);
                            }
                          }}
                          onKeyDown={(event) => {
                            if (event.key !== "Escape" || !expanded) return;
                            event.preventDefault();
                            document.getElementById(markerId)?.focus();
                            setSelected(null);
                            setHovered(null);
                          }}
                        >
                          <button
                            id={markerId}
                            type="button"
                            aria-label={`${meta.label}, ${time}${item.content ? `: ${item.content.slice(0, 80)}` : ""}`}
                            aria-expanded={expanded}
                            aria-controls={expanded ? previewId : undefined}
                            className="pointer-events-auto grid size-6 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-signal"
                            onClick={() => {
                              setSelected(selected === item.id ? null : item.id);
                              setHovered(null);
                            }}
                          >
                            <span
                              className="h-3 w-3 rounded-full ring-2 ring-ink-800 transition-transform"
                              style={{
                                background: meta.color,
                                transform: expanded ? "scale(1.5)" : "scale(1)",
                                opacity: item.status === "FAILED" ? 0.5 : 1,
                              }}
                            />
                          </button>
                          {expanded && (
                            <div id={previewId} className="pointer-events-auto w-full px-1.5 pb-2 sm:px-2">
                              <div className="rounded-xl border border-ink-600 bg-ink-950 p-2.5 shadow-card">
                                <div className="mb-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                                  <PlatformIcon platform={item.platform} size={14} />
                                  <span className="text-xs font-medium text-mist-100">{meta.label}</span>
                                  <time dateTime={item.scheduledAt ?? undefined} className="ml-auto font-mono text-xs text-mist-500">{time}</time>
                                </div>
                                <p className="whitespace-pre-wrap text-xs text-mist-300 [overflow-wrap:anywhere]">{item.content}</p>
                                <button
                                  type="button"
                                  disabled={deletingPostId === item.postId}
                                  onClick={() => deletePost(item.postId)}
                                  className="mt-2.5 w-full rounded-lg border border-state-error/30 px-2 py-1.5 text-xs font-medium text-state-error transition hover:bg-state-error/10 disabled:cursor-wait disabled:opacity-50"
                                >
                                  {deletingPostId === item.postId ? "Se șterge…" : "Șterge postarea"}
                                </button>
                              </div>
                            </div>
                          )}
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
          <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
          <span className="text-xs text-mist-500">{meta.short}</span>
        </div>
      ))}
    </div>
  );
}
