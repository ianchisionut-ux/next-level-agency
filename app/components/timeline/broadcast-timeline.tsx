"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

function positionPopover(anchor: { left: number; right: number; top: number; bottom: number }, width: number, height: number, viewportWidth: number, viewportHeight: number) {
  const gutter = 12;
  const gap = 10;
  if (anchor.right <= 0 || anchor.left >= viewportWidth || anchor.bottom <= 0 || anchor.top >= viewportHeight) return null;
  const left = Math.max(gutter, Math.min((anchor.left + anchor.right - width) / 2, viewportWidth - width - gutter));
  const below = viewportHeight - anchor.bottom - gutter - gap;
  const above = anchor.top - gutter - gap;
  const preferredTop = below >= height || below >= above ? anchor.bottom + gap : anchor.top - height - gap;
  return { left, top: Math.max(gutter, Math.min(preferredTop, viewportHeight - height - gutter)) };
}

export function BroadcastTimeline({ variants }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [selected, setSelected] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{ postId: string; message: string } | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const deletionInFlight = useRef<string | null>(null);
  const selectedItem = variants.find(item => item.id === selected) ?? null;

  async function deletePost(postId: string) {
    if (deletionInFlight.current) return;
    if (!confirm("Sigur vrei să ștergi această postare din NextLevel? Dacă este deja publicată, va rămâne pe rețeaua socială.")) return;

    deletionInFlight.current = postId;
    setDeleteError(null);
    setDeletingPostId(postId);
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(postId)}`, { method: "DELETE" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Postarea nu a putut fi ștearsă");
      setSelected(current => variants.find(item => item.id === current)?.postId === postId ? null : current);
      toast.success("Postarea a fost ștearsă din Timeline.");
      router.refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Postarea nu a putut fi ștearsă";
      setDeleteError({ postId, message });
      toast.error(message);
    } finally {
      deletionInFlight.current = null;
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
                      const expanded = selected === item.id;
                      const markerId = `timeline-marker-${item.id}`;

                      return (
                        <div
                          key={item.id}
                          className="pointer-events-none col-start-1 row-start-1 flex min-w-0 flex-col items-center self-start"
                          style={{ marginTop: marker.top, width: `${100 / marker.lanes}%`, marginLeft: `${100 * marker.lane / marker.lanes}%` }}
                        >
                          <button
                            id={markerId}
                            type="button"
                            aria-label={`${meta.label}, ${time}${item.content ? `: ${item.content.slice(0, 80)}` : ""}`}
                            aria-haspopup="dialog"
                            aria-expanded={expanded}
                            aria-controls={expanded ? `timeline-post-dialog-${item.id}` : undefined}
                            className="pointer-events-auto grid h-6 w-full max-w-6 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-signal"
                            onClick={(event) => {
                              opener.current = event.currentTarget;
                              setDeleteError(null);
                              setSelected(current => current === item.id ? null : item.id);
                            }}
                          >
                            <span
                              className="h-3 w-3 rounded-full ring-2 ring-ink-800 transition-transform"
                              style={{
                                background: meta.color,
                                transform: expanded ? "scale(1.5)" : "scale(1)",
                                opacity: item.status === "FAILED" ? 0.5 : 1,
                                maxWidth: "100%",
                              }}
                            />
                          </button>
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
      {selectedItem && (
        <TimelinePostModal
          key={selectedItem.id}
          item={selectedItem}
          opener={opener.current}
          onClose={() => setSelected(null)}
          onDelete={() => deletePost(selectedItem.postId)}
          deleting={deletingPostId === selectedItem.postId}
          deleteDisabled={deletingPostId !== null}
          error={deleteError?.postId === selectedItem.postId ? deleteError.message : null}
        />
      )}
    </div>
  );
}

function TimelinePostModal({ item, opener, onClose, onDelete, deleting, deleteDisabled, error }: {
  item: TimelineVariant;
  opener: HTMLButtonElement | null;
  onClose: () => void;
  onDelete: () => void;
  deleting: boolean;
  deleteDisabled: boolean;
  error: string | null;
}) {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const titleId = `timeline-post-title-${item.id}`;
  const meta = PLATFORM_META[item.platform];

  useLayoutEffect(() => {
    if (!opener || !card.current) return;
    let frame = 0;
    let disposed = false;
    const plotElement = opener.closest("[data-timeline-plot]");
    const update = () => {
      if (disposed) return;
      frame = 0;
      if (!opener.isConnected || !card.current) { close.current(); return; }
      const anchor = opener.getBoundingClientRect();
      const plot = plotElement?.getBoundingClientRect();
      if (plot && (anchor.right <= plot.left || anchor.left >= plot.right || anchor.bottom <= plot.top || anchor.top >= plot.bottom)) { close.current(); return; }
      const bounds = card.current.getBoundingClientRect();
      const next = positionPopover(anchor, bounds.width, bounds.height, window.innerWidth, window.innerHeight);
      if (!next) { close.current(); return; }
      setPosition(current => current?.left === next.left && current.top === next.top ? current : next);
    };
    const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    const observer = new ResizeObserver(schedule);
    observer.observe(card.current);
    if (plotElement) observer.observe(plotElement);
    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [opener]);

  useEffect(() => {
    card.current?.querySelector<HTMLButtonElement>("[data-popover-close]")?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !card.current?.contains(event.target) && !opener?.contains(event.target)) close.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close.current(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  return createPortal(
    <div className="signal-dashboard contents">
    <div
      ref={card}
      id={`timeline-post-dialog-${item.id}`}
      role="dialog"
      aria-labelledby={titleId}
      aria-modal="false"
      style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? "visible" : "hidden" }}
      className="fixed z-[110] flex max-h-[min(420px,calc(100dvh_-_24px))] w-80 max-w-[calc(100vw_-_24px)] flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-800 text-mist-100 shadow-floating"
    >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-ink-700 px-3 py-2.5">
          <div className="min-w-0">
            <h2 id={titleId} className="flex items-center gap-1.5 text-sm font-semibold">
              <PlatformIcon platform={item.platform} size={14} />
              {meta.label}
            </h2>
            {item.scheduledAt && (
              <time dateTime={item.scheduledAt} className="mt-1 block text-xs text-mist-500">
                {new Date(item.scheduledAt).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest" })}
              </time>
            )}
          </div>
          <button data-popover-close type="button" onClick={onClose} aria-label="Închide detaliile postării"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-sm text-mist-500 hover:bg-ink-700 hover:text-mist-100 focus-visible:outline-2 focus-visible:outline-signal">✕</button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-3 py-3">
          <p className="whitespace-pre-wrap text-sm leading-5 text-mist-100 [overflow-wrap:anywhere]">{item.content || "Postarea nu conține text."}</p>
          {error && <p role="alert" className="mt-3 rounded-lg border border-state-error/30 bg-state-error/10 p-2 text-xs text-state-error">{error}</p>}
        </div>
        <footer className="shrink-0 border-t border-ink-700 px-3 py-2.5">
          <button type="button" disabled={deleteDisabled} onClick={onDelete}
            className="w-full rounded-lg border border-state-error/30 px-3 py-1.5 text-xs font-medium text-state-error hover:bg-state-error/10 disabled:cursor-wait disabled:opacity-50">
            {deleting ? "Se șterge…" : deleteDisabled ? "Ștergere în curs…" : "Șterge postarea"}
          </button>
        </footer>
    </div>
    </div>,
    document.body,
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
