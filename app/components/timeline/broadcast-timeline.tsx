"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
                      const expanded = selected === item.id;
                      const markerId = `timeline-marker-${item.id}`;

                      return (
                        <div
                          key={item.id}
                          className="pointer-events-none col-start-1 row-start-1 flex min-w-0 flex-col items-center self-start"
                          style={{ marginTop: markerTop }}
                        >
                          <button
                            id={markerId}
                            type="button"
                            aria-label={`${meta.label}, ${time}${item.content ? `: ${item.content.slice(0, 80)}` : ""}`}
                            aria-haspopup="dialog"
                            aria-expanded={expanded}
                            aria-controls={expanded ? `timeline-post-dialog-${item.id}` : undefined}
                            className="pointer-events-auto grid size-6 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-signal"
                            onClick={(event) => {
                              opener.current = event.currentTarget;
                              setDeleteError(null);
                              setSelected(item.id);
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
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = `timeline-post-title-${item.id}`;
  const meta = PLATFORM_META[item.platform];

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previousOverflow = document.body.style.overflow;
    element.showModal(); // Native top layer escapes the chart's overflow and traps focus.
    document.body.style.overflow = "hidden";
    return () => {
      if (element.open) element.close();
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  return (
    <dialog
      ref={dialog}
      id={`timeline-post-dialog-${item.id}`}
      aria-labelledby={titleId}
      aria-modal="true"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-2xl overflow-hidden rounded-2xl border border-ink-600 bg-ink-800 p-0 text-mist-100 shadow-floating backdrop:bg-black/50"
    >
      <div className="flex max-h-[calc(100dvh_-_2rem)] flex-col">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-ink-700 p-5">
          <div className="min-w-0">
            <h2 id={titleId} className="flex items-center gap-2 font-display text-lg font-semibold">
              <PlatformIcon platform={item.platform} size={20} />
              {meta.label} · Detalii postare
            </h2>
            {item.scheduledAt && (
              <time dateTime={item.scheduledAt} className="mt-2 block text-sm text-mist-500">
                {new Date(item.scheduledAt).toLocaleString("ro-RO", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Bucharest" })} · ora României
              </time>
            )}
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Închide detaliile postării"
            className="grid size-9 shrink-0 place-items-center rounded-lg border border-ink-600 text-lg text-mist-500 hover:bg-ink-700 hover:text-mist-100 focus-visible:outline-2 focus-visible:outline-signal">✕</button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6">
          <p className="whitespace-pre-wrap text-sm leading-6 text-mist-100 [overflow-wrap:anywhere]">{item.content || "Postarea nu conține text."}</p>
          {error && <p role="alert" className="mt-4 rounded-lg border border-state-error/30 bg-state-error/10 p-3 text-sm text-state-error">{error}</p>}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-ink-700 px-5 py-4">
          <button type="button" onClick={onClose} className="rounded-lg border border-ink-600 px-4 py-2 text-sm text-mist-300 hover:bg-ink-700">Închide</button>
          <button type="button" disabled={deleteDisabled} onClick={onDelete}
            className="rounded-lg border border-state-error/30 px-4 py-2 text-sm font-medium text-state-error hover:bg-state-error/10 disabled:cursor-wait disabled:opacity-50">
            {deleting ? "Se șterge…" : deleteDisabled ? "Ștergere în curs…" : "Șterge postarea"}
          </button>
        </footer>
      </div>
    </dialog>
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
