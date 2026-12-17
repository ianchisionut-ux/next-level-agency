"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type DragEventHandler, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowUpRight, Eye, X, ChevronLeft, ChevronRight } from "lucide-react";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PLATFORM_META, type PlatformKey } from "@/lib/platform-meta";
import { DeletePostButton } from "@/app/components/posts/delete-post-button";

export interface PostPreviewData {
  id: string;
  title: string | null;
  status: string;
  scheduledAt: string | null;
  variants: { id: string; platform: string; publishFormat: string; content: string; mediaUrls: string[]; accountName: string; scheduledAt?: string | null }[];
  manualDraft?: { platform: string; content: string; mediaUrls: string[] } | null;
}

const HOVER_DELAY = 1000;
const PREVIEW_EVENT = "signal:post-preview-open";

/** Measure the rendered card so that even a short preview clears its trigger. */
function placeCard(anchor: DOMRect, bounds: DOMRect, cursorX?: number) {
  const gutter = 12, gap = 10;
  const width = document.documentElement?.clientWidth || window.innerWidth;
  if (anchor.right <= 0 || anchor.left >= width || anchor.bottom <= 0 || anchor.top >= window.innerHeight) return null;
  const center = cursorX ?? (anchor.left + anchor.right) / 2;
  const left = Math.max(gutter, Math.min(center - bounds.width / 2, width - bounds.width - gutter));
  const below = window.innerHeight - anchor.bottom - gutter - gap;
  const above = anchor.top - gutter - gap;
  const maxHeight = Math.min(420, window.innerHeight - gutter * 2, Math.max(200, below, above));
  const height = Math.min(maxHeight, bounds.height);
  const preferred = below >= height || below >= above ? anchor.bottom + gap : anchor.top - height - gap;
  return { left, top: Math.max(gutter, Math.min(preferred, window.innerHeight - height - gutter)), maxHeight };
}

/** Links retain normal navigation. Timeline dots are explicit preview buttons. */
export function PostPreviewLink({ post, children, className, draggable, onDragStart, onDragEnd, marker, tile }: {
  marker?: { id: string; label: string };
  tile?: boolean;
  post: PostPreviewData; children: ReactNode; className?: string; draggable?: boolean;
  onDragStart?: DragEventHandler<HTMLAnchorElement>; onDragEnd?: DragEventHandler<HTMLAnchorElement>;
}) {
  const link = useRef<HTMLAnchorElement | HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverPoint = useRef<{ x: number; y: number } | null>(null);
  const keyboardPreview = useRef(false);
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<ReturnType<typeof placeCard>>(null);
  const center = useRef<number | undefined>(undefined);
  const scrollBody = useRef<HTMLDivElement>(null);
  const [tracking, setTracking] = useState(false);
  const [variantIndex, setVariantIndex] = useState(0);
  const [mediaIndex, setMediaIndex] = useState(0);
  const variants = post.variants.length ? post.variants : post.manualDraft ? [{
    id: "manual", platform: post.manualDraft.platform, content: post.manualDraft.content,
    mediaUrls: post.manualDraft.mediaUrls, publishFormat: "POST", accountName: "Publicare manuală",
  }] : [];
  const variant = variants[variantIndex] ?? variants[0];
  // Uploaded media is HTTPS or a local asset; never turn untrusted URL schemes into active media.
  const media = (variant?.mediaUrls ?? []).filter(url => /^https:\/\//i.test(url) || /^\/(?!\/)/.test(url));
  const mediaUrl = media[mediaIndex] ?? media[0];
  const platform = variant?.platform as PlatformKey | undefined;
  const date = variant?.scheduledAt || post.scheduledAt;
  const platformLabel = platform && PLATFORM_META[platform]?.label || variant?.platform || "Postare";

  function cancelPending() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }

  function isChildControl(target: EventTarget | null) {
    return target instanceof Element && !!target.closest("button, input, select, textarea, [role='button']");
  }

  function close() {
    cancelPending();
    hoverPoint.current = null;
    setTracking(false);
    setVisible(false);
    setPosition(null);
    if (keyboardPreview.current && openerRef.current?.isConnected) openerRef.current.focus({ preventScroll: true });
    keyboardPreview.current = false;
    openerRef.current = null;
  }

  function open(fromKeyboard = false, opener: HTMLElement | null = link.current) {
    cancelPending();
    if (!opener?.isConnected) return;
    openerRef.current = opener;
    center.current = marker || fromKeyboard || opener === action.current ? undefined : hoverPoint.current?.x;
    keyboardPreview.current = fromKeyboard;
    setTracking(false);
    setVariantIndex(0);
    setMediaIndex(0);
    window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: id }));
    setVisible(true);
  }

  useLayoutEffect(() => {
    if (!visible || !openerRef.current || !card.current) return;
    const opener = openerRef.current;
    const plot = opener.closest("[data-timeline-plot]");
    const preview = card.current;
    let frame = 0;
    function update() {
      frame = 0;
      if (!opener.isConnected) { close(); return; }
      const rect = opener.getBoundingClientRect();
      const clip = plot?.getBoundingClientRect();
      if (clip && (rect.right <= clip.left || rect.left >= clip.right || rect.bottom <= clip.top || rect.top >= clip.bottom)) {
        close();
        return;
      }
      const next = placeCard(rect, preview.getBoundingClientRect(), center.current);
      if (!next) { close(); return; }
      setPosition(current => current?.left === next.left && current.top === next.top && current.maxHeight === next.maxHeight ? current : next);
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    const observer = new ResizeObserver(schedule);
    observer.observe(preview);
    observer.observe(opener);
    if (plot) observer.observe(plot);
    window.addEventListener("resize", schedule);
    if (plot) window.addEventListener("scroll", schedule, true);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [visible]);

  useEffect(() => {
    if (!tracking && !visible) return;
    function dismiss(event: Event) {
      if (event.type === PREVIEW_EVENT && (event as CustomEvent).detail === id) return;
      if (event.type === "scroll" && ((visible && marker) || card.current?.contains(event.target as Node))) return;
      if (event.type === "pointerdown" && (card.current?.contains(event.target as Node) || link.current?.contains(event.target as Node) || action.current?.contains(event.target as Node))) {
        cancelPending();
        return;
      }
      if (event.type === PREVIEW_EVENT) keyboardPreview.current = false;
      close();
    }
    function escape(event: KeyboardEvent) { if (event.key === "Escape") dismiss(event); }
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", escape);
    window.addEventListener(PREVIEW_EVENT, dismiss);
    return () => {
      cancelPending();
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", escape);
      window.removeEventListener(PREVIEW_EVENT, dismiss);
    };
  }, [id, tracking, visible, !!marker]);

  useEffect(() => () => cancelPending(), []);

  useEffect(() => {
    if (position && keyboardPreview.current) card.current?.querySelector<HTMLButtonElement>("[data-popover-close]")?.focus({ preventScroll: true });
  }, [!!position]);

  function track(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "touch" || visible) return;
    if (isChildControl(event.target) && !marker) {
      hoverPoint.current = null;
      cancelPending();
      setTracking(false);
      return;
    }
    const point = hoverPoint.current;
    if (point && Math.hypot(event.clientX - point.x, event.clientY - point.y) <= 2) return;
    hoverPoint.current = { x: event.clientX, y: event.clientY };
    setTracking(true);
    cancelPending();
    timer.current = setTimeout(() => open(), HOVER_DELAY);
  }

  const trigger = {
    className, "aria-haspopup": "dialog" as const, "aria-expanded": visible, "aria-controls": visible ? id : undefined,
    ref: (element: HTMLAnchorElement | HTMLButtonElement | null) => { link.current = element; },
    onPointerEnter: track, onPointerMove: track, onPointerCancel: close, onBlur: cancelPending,
    onPointerLeave: () => { hoverPoint.current = null; cancelPending(); setTracking(false); },
  };
  const href = `/dashboard/posts/${post.id}`;
  return <>
    {marker ? <button {...trigger} id={marker.id} type="button" aria-label={marker.label}
      onClick={event => visible ? close() : open(event.detail === 0)}>{children}</button> :
      <div className={`contents min-w-0 flex-1 items-center max-lg:grid pointer-coarse:grid ${tile ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_auto] gap-1"}`}>
      <Link {...trigger} href={href}
        aria-keyshortcuts="Shift+Enter" aria-description="Ține cursorul nemișcat 1 secundă pentru previzualizare sau apasă Shift+Enter."
        draggable={draggable}
        onDragStart={event => { close(); onDragStart?.(event); }} onDragEnd={onDragEnd}
        onClick={close}
        onKeyDown={event => {
          if (event.key === "Enter" && event.shiftKey) { event.preventDefault(); open(true); }
          else cancelPending();
        }}>
        {children}
      </Link>
      <button ref={action} type="button" aria-haspopup="dialog" aria-expanded={visible} aria-controls={visible ? id : undefined}
        aria-label={`Previzualizează ${post.title || platformLabel}`}
        onClick={event => visible ? close() : open(event.detail === 0, event.currentTarget)}
        className="hidden min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg text-xs font-medium text-signal hover:bg-signal-soft focus-visible:outline-2 focus-visible:outline-signal max-lg:flex pointer-coarse:flex">
        <Eye size={17} aria-hidden="true" />{tile && "Vezi"}
      </button>
      </div>}
    {visible && createPortal(<div className="signal-dashboard contents">
      <div ref={card} id={id} role="dialog" aria-modal="false" aria-label={`Previzualizare: ${post.title || platformLabel}`}
        className="fixed z-[150] flex w-80 max-w-[calc(100%_-_24px)] max-h-[min(420px,calc(100dvh_-_24px))] flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-800 text-mist-100 shadow-floating"
        style={position ?? { top: 0, left: 0, visibility: "hidden" }}>
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-ink-700 px-3 py-2.5">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              {platform && PLATFORM_META[platform] && <PlatformIcon platform={platform} size={14} />}
              <span className="truncate">{platformLabel}{variant?.publishFormat === "STORY" ? " · Story" : variant?.publishFormat === "REEL" ? " · Reel" : ""}</span>
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-mist-500">
              {post.status === "DRAFT" && <span>Ciornă{date ? " ·" : ""}</span>}
              {date && <time dateTime={date}>{new Date(date).toLocaleString("ro-RO", {
                day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest",
              })}</time>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Link href={href} aria-label="Deschide postarea" onClick={close}
              className="grid size-7 place-items-center rounded-lg text-mist-500 hover:bg-ink-700 hover:text-signal max-lg:size-11 pointer-coarse:size-11"><ArrowUpRight size={16} /></Link>
            <button type="button" data-popover-close onClick={close} aria-label="Închide previzualizarea"
              className="grid size-7 place-items-center rounded-lg text-mist-500 hover:bg-ink-700 hover:text-mist-100 max-lg:size-11 pointer-coarse:size-11"><X size={15} /></button>
          </div>
        </header>
        <div ref={scrollBody} className="min-h-0 overflow-y-auto overscroll-contain px-3 py-3">
          {variants.length > 1 && <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Platforma previzualizării">
            {variants.map((item, index) => <button key={item.id} type="button" aria-pressed={variantIndex === index}
              aria-label={`${PLATFORM_META[item.platform as PlatformKey]?.label || item.platform} · ${item.accountName}`}
              onClick={() => { setVariantIndex(index); setMediaIndex(0); if (scrollBody.current) scrollBody.current.scrollTop = 0; }}
              className={`rounded-lg border px-2 py-1 text-xs max-lg:min-h-10 pointer-coarse:min-h-10 [overflow-wrap:anywhere] ${variantIndex === index ? "border-signal bg-signal/10 text-signal" : "border-ink-700 text-mist-300"}`}>
              {variants.some(other => other.id !== item.id && other.platform === item.platform) && item.accountName
                ? item.accountName : PLATFORM_META[item.platform as PlatformKey]?.label || item.platform}
            </button>)}
          </div>}
          {variant?.publishFormat === "STORY" && variant.content && <p className="mb-1 text-xs font-semibold text-mist-500">Note interne pentru Story</p>}
          <p className="whitespace-pre-wrap text-sm leading-5 text-mist-100 [overflow-wrap:anywhere]">{variant?.content || (!mediaUrl && (post.title || "Postarea nu conține text."))}</p>
          {mediaUrl && <div className="mt-3 overflow-hidden rounded-lg border border-ink-700 bg-ink-900">
            {/\.(mp4|mov)(?:[?#]|$)/i.test(mediaUrl)
              ? <video key={mediaUrl} src={mediaUrl} controls playsInline preload="none" className="max-h-80 w-full object-contain" />
              : <img src={mediaUrl} alt={`Vizualul postării ${mediaIndex + 1} din ${media.length}`} className="max-h-80 w-full object-contain" />}
            {media.length > 1 && <div className="flex items-center justify-center gap-3 border-t border-ink-700 py-1.5 text-xs">
              <button type="button" disabled={mediaIndex === 0} onClick={() => setMediaIndex(i => i - 1)} aria-label="Fișierul anterior" className="grid size-8 place-items-center rounded-md hover:bg-ink-700 disabled:opacity-30"><ChevronLeft size={17} /></button>
              <span aria-live="polite">{mediaIndex + 1} / {media.length}</span>
              <button type="button" disabled={mediaIndex >= media.length - 1} onClick={() => setMediaIndex(i => i + 1)} aria-label="Fișierul următor" className="grid size-8 place-items-center rounded-md hover:bg-ink-700 disabled:opacity-30"><ChevronRight size={17} /></button>
            </div>}
          </div>}
        </div>
        {post.status !== "PUBLISHING" && <footer className="shrink-0 border-t border-ink-700 px-3 py-2.5 empty:hidden">
          <DeletePostButton postId={post.id} title={post.title || variant?.content.slice(0, 60) || platformLabel} mode="card" onDeletedAction={close} />
        </footer>}
      </div>
    </div>, document.body)}
  </>;
}
