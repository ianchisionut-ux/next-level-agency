"use client";

import { useEffect, useId, useRef, useState, type DragEventHandler, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Eye, X, ChevronLeft, ChevronRight } from "lucide-react";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PLATFORM_META, type PlatformKey } from "@/lib/platform-meta";
import { StatusBadge } from "@/app/components/ui/status-badge";

export interface PostPreviewData {
  id: string;
  title: string | null;
  status: string;
  scheduledAt: string | null;
  variants: { id: string; platform: string; publishFormat: string; content: string; mediaUrls: string[]; accountName: string }[];
  manualDraft?: { platform: string; content: string; mediaUrls: string[] } | null;
}

const HOVER_DELAY = 1500;
const PREVIEW_EVENT = "signal:post-preview-open";

/** A regular navigation link; hovering previews only data already authorized by the server page. */
export function PostPreviewLink({ post, children, className, draggable, onDragStart, onDragEnd }: {
  post: PostPreviewData; children: ReactNode; className?: string; draggable?: boolean;
  onDragStart?: DragEventHandler<HTMLAnchorElement>; onDragEnd?: DragEventHandler<HTMLAnchorElement>;
}) {
  const link = useRef<HTMLAnchorElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverPoint = useRef<{ x: number; y: number } | null>(null);
  const keyboardPreview = useRef(false);
  const id = useId();
  const [position, setPosition] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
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
    setPosition(null);
    if (keyboardPreview.current && link.current?.isConnected) link.current.focus({ preventScroll: true });
    keyboardPreview.current = false;
  }

  function open(fromKeyboard = false) {
    cancelPending();
    const bounds = link.current?.getBoundingClientRect();
    if (!bounds) return;
    const width = Math.min(440, window.innerWidth - 24);
    const height = Math.min(620, window.innerHeight - 24);
    const right = bounds.right + 12;
    const left = right + width <= window.innerWidth - 12 ? right : Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12));
    const top = Math.max(12, Math.min(bounds.top, window.innerHeight - height - 12));
    keyboardPreview.current = fromKeyboard;
    setTracking(false);
    setVariantIndex(0);
    setMediaIndex(0);
    window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: id }));
    setPosition({ left, top, width, height });
  }

  useEffect(() => {
    if (!tracking && !position) return;
    function dismiss(event: Event) {
      if (event.type === PREVIEW_EVENT && (event as CustomEvent).detail === id) return;
      if (event.type === "scroll" && card.current?.contains(event.target as Node)) return;
      if (event.type === "pointerdown" && (card.current?.contains(event.target as Node) || link.current?.contains(event.target as Node))) {
        cancelPending();
        return;
      }
      close();
    }
    function escape(event: KeyboardEvent) { if (event.key === "Escape") dismiss(event); }
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", escape);
    window.addEventListener(PREVIEW_EVENT, dismiss);
    return () => {
      cancelPending();
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", escape);
      window.removeEventListener(PREVIEW_EVENT, dismiss);
    };
  }, [id, tracking, !!position]);

  useEffect(() => () => cancelPending(), []);

  useEffect(() => {
    if (position && keyboardPreview.current) card.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [position]);

  return <>
    <Link ref={link} href={`/dashboard/posts/${post.id}`} className={className}
      aria-haspopup="dialog" aria-expanded={!!position} aria-controls={position ? id : undefined}
      aria-keyshortcuts="Shift+Enter" aria-description="Ține cursorul nemișcat 1,5 secunde pentru previzualizare sau apasă Shift+Enter."
      draggable={draggable}
      onDragStart={event => { close(); onDragStart?.(event); }} onDragEnd={onDragEnd}
      onPointerEnter={event => {
        if (event.pointerType === "touch" || position || isChildControl(event.target)) return;
        hoverPoint.current = { x: event.clientX, y: event.clientY };
        setTracking(true);
        cancelPending();
        timer.current = setTimeout(() => open(), HOVER_DELAY);
      }}
      onPointerMove={event => {
        if (isChildControl(event.target)) { hoverPoint.current = null; cancelPending(); setTracking(false); return; }
        if (!hoverPoint.current && event.pointerType !== "touch" && !position) {
          hoverPoint.current = { x: event.clientX, y: event.clientY };
          setTracking(true);
          cancelPending();
          timer.current = setTimeout(() => open(), HOVER_DELAY);
          return;
        }
        const point = hoverPoint.current;
        if (!point || position || Math.hypot(event.clientX - point.x, event.clientY - point.y) <= 2) return;
        hoverPoint.current = { x: event.clientX, y: event.clientY };
        cancelPending();
        timer.current = setTimeout(() => open(), HOVER_DELAY);
      }}
      onPointerLeave={() => { hoverPoint.current = null; cancelPending(); setTracking(false); }} onPointerCancel={close} onBlur={cancelPending}
      onClick={close}
      onKeyDown={event => {
        if (event.key === "Enter" && event.shiftKey) { event.preventDefault(); open(true); }
        else cancelPending();
      }}>
      {children}
    </Link>
    {position && createPortal(<div className="signal-dashboard contents">
      <div ref={card} id={id} role="dialog" aria-modal="false" aria-label={`Previzualizare: ${post.title || "Postare"}`}
        className="fixed z-[150] flex flex-col overflow-hidden rounded-2xl border border-ink-600 bg-ink-800 text-mist-100 shadow-[0_16px_64px_#10284933]"
        style={{ left: position.left, top: position.top, width: position.width, maxHeight: position.height }}>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-700 bg-signal/5 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2 text-sm font-bold"><Eye size={17} className="shrink-0 text-signal" />Previzualizare postare</div>
          <button type="button" onClick={close} aria-label="Închide previzualizarea" className="grid size-8 shrink-0 place-items-center rounded-lg border border-ink-700 hover:bg-ink-900"><X size={17} /></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2"><StatusBadge status={post.status} />
            {post.scheduledAt && <time dateTime={post.scheduledAt} className="text-xs text-mist-500">{new Date(post.scheduledAt).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "medium", timeStyle: "short" })} · România</time>}
          </div>
          {post.title && <h3 className="mb-3 break-words text-base font-bold">{post.title}</h3>}
          {variants.length > 1 && <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Platforma previzualizării">
            {variants.map((item, index) => <button key={item.id} type="button" aria-pressed={variantIndex === index}
              onClick={() => { setVariantIndex(index); setMediaIndex(0); }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs ${variantIndex === index ? "border-signal bg-signal/10 text-signal" : "border-ink-700 text-mist-300"}`}>
              {PLATFORM_META[item.platform as PlatformKey]?.label || item.platform}
            </button>)}
          </div>}
          {variant && <div className="mb-3 flex items-center gap-2 text-sm">
            {platform && PLATFORM_META[platform] && <PlatformIcon platform={platform} size={18} />}
            <div className="min-w-0"><p className="break-words font-semibold">{variant.accountName || platformLabel}</p><p className="text-xs text-mist-500">{platformLabel} · {variant.publishFormat === "STORY" ? "Story" : variant.publishFormat === "REEL" ? "Reel" : "Postare"}</p></div>
          </div>}
          {mediaUrl && <div className="mb-3 overflow-hidden rounded-xl border border-ink-700 bg-ink-900">
            {/\.(mp4|mov)(?:[?#]|$)/i.test(mediaUrl)
              ? <video key={mediaUrl} src={mediaUrl} controls playsInline preload="none" className="max-h-80 w-full object-contain" />
              : <img src={mediaUrl} alt={`Vizualul postării ${mediaIndex + 1} din ${media.length}`} className="max-h-80 w-full object-contain" />}
            {media.length > 1 && <div className="flex items-center justify-center gap-3 border-t border-ink-700 py-1.5 text-xs">
              <button type="button" disabled={mediaIndex === 0} onClick={() => setMediaIndex(i => i - 1)} aria-label="Fișierul anterior" className="grid size-8 place-items-center rounded-md hover:bg-ink-700 disabled:opacity-30"><ChevronLeft size={17} /></button>
              <span aria-live="polite">{mediaIndex + 1} / {media.length}</span>
              <button type="button" disabled={mediaIndex >= media.length - 1} onClick={() => setMediaIndex(i => i + 1)} aria-label="Fișierul următor" className="grid size-8 place-items-center rounded-md hover:bg-ink-700 disabled:opacity-30"><ChevronRight size={17} /></button>
            </div>}
          </div>}
          <p className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{variant?.content || "Postarea nu conține text."}</p>
        </div>
        <footer className="shrink-0 border-t border-ink-700 px-4 py-3 text-right"><Link href={`/dashboard/posts/${post.id}`} className="text-sm font-semibold text-signal hover:underline">Deschide postarea →</Link></footer>
      </div>
    </div>, document.body)}
  </>;
}
