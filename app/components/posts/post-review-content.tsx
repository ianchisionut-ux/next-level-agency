"use client";

import { useState } from "react";

function MediaPreview({ urls, label }: { urls: string[]; label: string }) {
  const [index, setIndex] = useState(0);
  const url = urls[index];
  const video = /\.(mp4|mov|webm|m4v)(?:[?#]|$)/i.test(url);
  const title = `${label} · ${video ? "Video" : "Imagine"} ${index + 1} din ${urls.length}`;
  const valid = /^https?:\/\//i.test(url);
  const size = "max-h-[60vh] w-full rounded-xl object-contain";

  return (
    <figure className="min-w-0">
      <div className="rounded-xl bg-ink-900">
        {!valid ? (
          <p className="p-3 text-sm text-state-error">Fișier indisponibil.</p>
        ) : video ? (
          <video key={url} src={url} aria-label={title} className={size} controls playsInline preload="metadata" />
        ) : (
          <img src={url} alt={title} loading="lazy" decoding="async" className={size} />
        )}
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        {urls.length > 1 && (
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Fișierul anterior" onClick={() => setIndex(index - 1)} disabled={index === 0}
              className="size-9 rounded-lg border border-ink-600 text-lg hover:bg-ink-900 disabled:opacity-40">←</button>
            <span className="tabular-nums" aria-live="polite">{index + 1} din {urls.length}</span>
            <button type="button" aria-label="Fișierul următor" onClick={() => setIndex(index + 1)} disabled={index === urls.length - 1}
              className="size-9 rounded-lg border border-ink-600 text-lg hover:bg-ink-900 disabled:opacity-40">→</button>
          </div>
        )}
        {valid && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="py-2 font-semibold text-signal-bright hover:underline">
            Deschide originalul ↗
          </a>
        )}
      </figcaption>
    </figure>
  );
}

export function PostReviewContent({
  label, text, mediaUrls, onEdit, saving, story = false,
}: {
  label: string;
  text: string;
  mediaUrls: string[];
  onEdit?: (value: string) => void;
  saving: boolean;
  story?: boolean;
}) {
  const [copied, setCopied] = useState<"ok" | "error" | null>(null);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("ok");
    } catch {
      setCopied("error");
    }
    setTimeout(() => setCopied(null), 3000);
  }

  return (
    <div className={mediaUrls.length ? "grid items-start gap-4 md:grid-cols-[minmax(0,40%)_minmax(0,1fr)] md:gap-6" : ""}>
      {mediaUrls.length > 0 && <MediaPreview key={mediaUrls.join("|")} urls={mediaUrls} label={label} />}
      <div className="min-w-0">
        {story && (
          <p className="mb-2 text-xs font-semibold text-mist-500">
            Note interne pentru Story · Acest text nu se publică.
          </p>
        )}
        {onEdit ? (
          <textarea
            aria-label={`${story ? "Note pentru Story" : "Text"} · ${label}`}
            value={text}
            onChange={(event) => onEdit(event.target.value)}
            rows={story ? 6 : 12}
            disabled={saving}
            className="input resize-y leading-relaxed"
          />
        ) : (
          <>
            <p className="whitespace-pre-wrap text-sm leading-6 text-mist-100 [overflow-wrap:anywhere]">{text}</p>
            {text && (
              <button type="button" onClick={copyText} className="mt-2 py-2 text-xs font-semibold text-signal-bright hover:underline">
                <span aria-live="polite">
                  {copied === "ok" ? "Text copiat" : copied === "error" ? "Selectează textul și copiază-l manual" : "Copiază textul"}
                </span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
