"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { CloudUpload, LoaderCircle } from "lucide-react";

const MAX_FILE_BYTES = 500 * 1024 * 1024;

export function MediaUploader({
  mediaUrls, onUpload, onChange, meta, story, uploading, disabled = false,
}: {
  mediaUrls: string[];
  onUpload: (files: File[]) => Promise<string | void>;
  onChange: (urls: string[]) => void;
  meta: boolean;
  story: boolean;
  uploading: boolean;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const receiving = useRef(false);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const helpId = useId();
  const errorId = `${helpId}-error`;
  const canAdd = !meta || mediaUrls.length < (story ? 1 : 10);
  const busy = uploading || pending;
  const locked = disabled || busy || !canAdd;
  const ordered = meta && mediaUrls.length > 1;
  const accept = meta && story ? "image/jpeg,video/mp4,video/quicktime"
    : meta && mediaUrls.length ? "image/jpeg"
    : "image/jpeg,image/png,image/webp,video/mp4,video/quicktime";
  const formats = meta && story ? "JPEG, MP4 sau MOV · un singur fișier"
    : meta && mediaUrls.length ? "JPEG · cel mult 10 fotografii în galerie"
    : "JPEG, PNG, WebP, MP4 sau MOV";

  function resetDrag() {
    dragDepth.current = 0;
    setDragging(false);
  }

  async function addFiles(files: File[]) {
    if (locked || receiving.current || !files.length) return;
    resetDrag();
    setError(null);
    const unsupported = files.find(file => !accept.split(",").includes(file.type));
    if (unsupported) {
      setError(`Fișierul „${unsupported.name}” nu este acceptat. Alege ${formats}.`);
      return;
    }
    const oversized = files.find(file => file.size > MAX_FILE_BYTES);
    if (oversized) {
      setError(`Fișierul „${oversized.name}” depășește limita de 500 MB.`);
      return;
    }
    receiving.current = true;
    setPending(true);
    try {
      // Both picker and drop keep the existing composer validation/Blob pipeline.
      const message = await onUpload(files);
      if (message) setError(message);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Fișierele nu au putut fi încărcate. Încearcă din nou.");
    } finally {
      receiving.current = false;
      setPending(false);
    }
  }

  function onDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (locked || receiving.current || !Array.from(event.dataTransfer.types).includes("Files")) return;
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragging(false);
  }

  function move(index: number, step: number) {
    if (disabled || busy) return;
    const next = mediaUrls.slice();
    [next[index], next[index + step]] = [next[index + step], next[index]];
    onChange(next);
  }

  return (
    <div role="group" aria-label="Fișiere media" className="min-w-0 basis-full w-full space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={!meta || !story}
        disabled={locked}
        tabIndex={-1}
        aria-label="Alege imagini sau videoclipuri"
        className="sr-only"
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void addFiles(files);
        }}
      />
      <div
        data-media-dropzone="true"
        data-drag-active={dragging && !locked}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        onDragOver={event => {
          event.preventDefault();
          event.dataTransfer.dropEffect = locked || receiving.current || !Array.from(event.dataTransfer.types).includes("Files") ? "none" : "copy";
        }}
        onDrop={event => {
          event.preventDefault();
          resetDrag();
          if (locked || receiving.current) return;
          const files = Array.from(event.dataTransfer.files);
          if (!files.length) {
            setError("Trage fișiere imagine sau video în această zonă, nu linkuri.");
            return;
          }
          void addFiles(files);
        }}
      >
        <button
          type="button"
          disabled={locked}
          aria-busy={busy}
          aria-describedby={`${helpId}${error ? ` ${errorId}` : ""}`}
          onClick={() => { if (!locked && !receiving.current) inputRef.current?.click(); }}
          className={`flex min-h-[152px] w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-5 py-5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:cursor-not-allowed disabled:opacity-60 ${
            dragging && !locked ? "border-signal bg-signal-soft text-signal" : "border-signal/35 bg-signal/5 text-mist-100 hover:border-signal hover:bg-signal-soft"
          }`}
        >
          <span className="flex size-11 items-center justify-center rounded-full bg-signal/10 text-signal" aria-hidden="true">
            {busy ? <LoaderCircle size={23} className="motion-safe:animate-spin" /> : <CloudUpload size={23} />}
          </span>
          <span className="text-sm font-semibold">
            {busy ? "Se încarcă fișierele…" : !canAdd ? (story ? "Fișierul pentru Story este adăugat" : "Ai adăugat 10 fotografii")
              : dragging ? "Lasă fișierele aici" : "Trage imagini sau videoclipuri aici"}
          </span>
          <span className="text-xs text-mist-500" id={helpId}>
            {!canAdd ? "Elimină un fișier pentru a adăuga altul." : `${formats} · maximum 500 MB / fișier`}
          </span>
          {canAdd && !busy && <span className="mt-1 rounded-lg bg-signal px-3 py-1.5 text-xs font-semibold text-white">sau alege fișiere</span>}
          {busy && <span role="status" className="text-xs text-mist-500">Așteaptă finalizarea încărcării.</span>}
        </button>
      </div>
      {error && <p id={errorId} role="alert" className="rounded-lg border border-state-error/20 bg-state-error/5 px-3 py-2 text-sm text-state-error">{error}</p>}
      {ordered && <p className="text-xs text-mist-500">Ordinea fotografiilor · {mediaUrls.length}/10</p>}
      {!!mediaUrls.length && <div className="flex flex-wrap gap-2">
        {mediaUrls.map((url, index) => <div key={url} className="w-20 overflow-hidden rounded-lg border border-ink-600">
          <div className="relative h-20">
            {/\.(mp4|mov)(?:[?#]|$)/i.test(url)
              ? <video src={url} className="h-full w-full object-cover" preload="metadata" aria-label={`Videoclipul ${index + 1}`} />
              : <img src={url} alt={`Fotografia ${index + 1}`} className="h-full w-full object-cover" />}
            {ordered && <span className="absolute left-0 top-0 rounded-br-md bg-black/75 px-1.5 py-1 text-xs text-white">{index + 1}</span>}
            <button type="button" disabled={disabled || busy} aria-label={`Elimină fișierul ${index + 1}`}
              onClick={() => onChange(mediaUrls.filter((_, current) => current !== index))}
              className="absolute right-0 top-0 size-8 rounded-bl-lg bg-black/75 text-white hover:bg-black disabled:opacity-40">×</button>
          </div>
          {ordered && <div className="flex">
            <button type="button" className="h-9 flex-1 hover:bg-signal-soft disabled:opacity-30" disabled={disabled || busy || index === 0}
              aria-label={`Mută fotografia ${index + 1} la stânga`} onClick={() => move(index, -1)}>←</button>
            <button type="button" className="h-9 flex-1 hover:bg-signal-soft disabled:opacity-30" disabled={disabled || busy || index === mediaUrls.length - 1}
              aria-label={`Mută fotografia ${index + 1} la dreapta`} onClick={() => move(index, 1)}>→</button>
          </div>}
        </div>)}
      </div>}
    </div>
  );
}
