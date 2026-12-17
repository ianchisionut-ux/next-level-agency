"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Pencil, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import { useToast } from "@/app/components/ui/toast";
import { PROJECT_DESCRIPTION_MAX_LENGTH } from "@/lib/portfolio-description-fields";
import { PORTFOLIO_IMAGE_MAX_BYTES, PORTFOLIO_TITLE_MAX_LENGTH, PORTFOLIO_URL_MAX_LENGTH } from "@/lib/portfolio-item-fields";

type Entry = { id: string; title: string; url: string; image: string; revision: number } & (
  | { kind: "project"; description: string; removed: boolean }
  | { kind: "client" }
);
type Action = "edit" | "remove" | "restore";
type Request = { item: Entry; action: Action };

export function PortfolioEntry({ item }: { item: Entry }) {
  const router = useRouter();
  const toast = useToast();
  const [refreshing, startTransition] = useTransition();
  // Keep the original revision for the entire edit, even if the page refreshes.
  const [request, setRequest] = useState<Request | null>(null);
  const project = item.kind === "project";

  function saved(message: string) {
    setRequest(null);
    toast.success(message);
    startTransition(() => router.refresh());
  }

  return (
    <>
      <article aria-busy={refreshing} className="glass-card flex min-w-0 flex-col gap-3 rounded-2xl border border-ink-700 bg-ink-800 p-4">
        <div className="flex items-center gap-3">
          <img alt="" src={item.image} loading="lazy" className={project
            ? "aspect-video w-28 shrink-0 rounded-lg border border-ink-700 bg-white object-cover object-top"
            : "size-16 shrink-0 rounded-lg border border-ink-700 bg-white object-contain p-1"} />
          <div className="min-w-0 flex-1">
            <h3 className="break-words font-display font-semibold text-mist-100">{item.title}</h3>
            {/^https?:\/\//i.test(item.url) && (
              <a href={item.url} target="_blank" rel="noopener noreferrer" title={item.url}
                className="block truncate text-sm text-signal hover:underline">{item.url.replace(/^https?:\/\//i, "")} ↗</a>
            )}
          </div>
        </div>
        {project && item.description && (
          <p className="line-clamp-2 break-words text-sm text-mist-500">{item.description}</p>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-end gap-2">
          {project && item.removed ? (
            <Button type="button" variant="secondary" disabled={refreshing} aria-haspopup="dialog"
              aria-label={"Restabilește " + item.title} onClick={() => setRequest({ item, action: "restore" })}
              icon={<RotateCcw size={15} aria-hidden />}>Restabilește</Button>
          ) : (
            <>
              {project && (
                <Button type="button" variant="danger" disabled={refreshing} aria-haspopup="dialog"
                  aria-label={"Șterge " + item.title + " din portofoliu"} onClick={() => setRequest({ item, action: "remove" })}
                  icon={<Trash2 size={15} aria-hidden />}>Șterge</Button>
              )}
              <Button type="button" variant="secondary" disabled={refreshing} aria-haspopup="dialog"
                aria-label={"Editează " + item.title} onClick={() => setRequest({ item, action: "edit" })}
                icon={<Pencil size={15} aria-hidden />}>Editează</Button>
            </>
          )}
        </div>
      </article>
      {request && <EntryDialog {...request} onClose={() => setRequest(null)} onSaved={saved} />}
    </>
  );
}

function EntryDialog({ item, action, onClose, onSaved }: Request & { onClose: () => void; onSaved: (message: string) => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const project = item.kind === "project";
  const editing = action === "edit";
  const removing = action === "remove";
  const initialDescription = project ? item.description : "";
  const [title, setTitle] = useState(item.title);
  const [url, setUrl] = useState(item.url);
  const [description, setDescription] = useState(initialDescription);
  const [replacement, setReplacement] = useState<{ file: File; src: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const dirty = title !== item.title || url !== item.url || description !== initialDescription || !!replacement;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (replacement) return () => URL.revokeObjectURL(replacement.src);
  }, [replacement]);

  useEffect(() => {
    if (!dirty && !pending) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, pending]);

  function cancel() {
    if (pending || (dirty && !window.confirm("Renunți la modificările nesalvate?"))) return;
    onClose();
  }

  function selectImage(file?: File) {
    setError("");
    if (file && (!file.size || file.size > PORTFOLIO_IMAGE_MAX_BYTES || !/^image\/(jpeg|png|webp)$/.test(file.type))) {
      setError("Alege o imagine JPG, PNG sau WebP de maximum 4 MB.");
      file = undefined;
    }
    if (!file && input.current) input.current.value = "";
    setReplacement(file ? { file, src: URL.createObjectURL(file) } : null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (editing && !dirty)) return;
    const data = new FormData();
    data.set("kind", item.kind);
    data.set("id", item.id);
    data.set("revision", String(item.revision));
    if (editing) {
      if (!title.trim()) return setError("Completează numele.");
      const address = url.trim();
      if (project && !address) return setError("Completează adresa site-ului.");
      data.set("title", title.trim());
      data.set("url", address && !/^[a-z][a-z\d+.-]*:\/\//i.test(address) ? "https://" + address : address);
      if (project) data.set("description", description);
      if (replacement) data.set("image", replacement.file);
    } else if (action === "restore") {
      data.set("restore", "true");
    }

    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/portfolio/items", {
        method: removing ? "DELETE" : "PATCH",
        headers: { "X-Portfolio-Request": "1" },
        body: data,
      });
      const result = await response.json().catch(() => null) as { id?: string; revision?: number; error?: string } | null;
      if (!response.ok || result?.id !== item.id) {
        setError(result?.error ?? (response.status === 413
          ? "Imaginea este prea mare. Alege una de maximum 4 MB."
          : "Nu am putut salva modificările. Încearcă din nou."));
        return;
      }
      onSaved(removing ? "Site-ul a fost mutat în „Site-uri șterse”." : editing
        ? "Modificările au fost publicate." : "Site-ul a revenit în portofoliu.");
    } catch {
      setError("Conexiunea a fost întreruptă. Verifică dacă modificările au fost salvate înainte de a reîncerca.");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={id} onCancel={event => { event.preventDefault(); cancel(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_24px)] w-[calc(100vw_-_24px)] max-w-lg overflow-hidden rounded-2xl border border-ink-600 bg-ink-800 p-0 text-mist-100 shadow-floating backdrop:bg-slate-950/45">
      <form onSubmit={submit} aria-busy={pending} className="flex max-h-[calc(100dvh_-_28px)] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-700 py-2 pl-5 pr-2">
          <h2 id={id} className="font-display text-lg font-semibold">
            {editing ? (project ? "Editează proiectul" : "Editează clientul")
              : removing ? "Ștergi site-ul din portofoliu?" : "Restabilești site-ul?"}
          </h2>
          <button type="button" onClick={cancel} disabled={pending} aria-label="Închide"
            className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-ink-900"><X size={18} aria-hidden /></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-5">
          {editing ? (
            <fieldset disabled={pending} className="min-w-0 space-y-4">
              <div>
                <label htmlFor={id + "-title"} className="mb-1.5 block text-sm font-medium">{project ? "Numele proiectului" : "Numele clientului"}</label>
                <input id={id + "-title"} name="title" value={title} onChange={event => setTitle(event.target.value)}
                  className="input w-full" maxLength={PORTFOLIO_TITLE_MAX_LENGTH} required />
              </div>
              <div>
                <label htmlFor={id + "-url"} className="mb-1.5 block text-sm font-medium">{project ? "Adresa site-ului" : "Adresa site-ului clientului (opțional)"}</label>
                <input id={id + "-url"} name="url" value={url} onChange={event => setUrl(event.target.value)}
                  className="input w-full" inputMode="url" placeholder="https://exemplu.ro" autoCapitalize="none"
                  spellCheck={false} maxLength={PORTFOLIO_URL_MAX_LENGTH} required={project} />
              </div>
              {project && (
                <div>
                  <label htmlFor={id + "-description"} className="mb-1.5 block text-sm font-medium">Descriere publică (opțional)</label>
                  <textarea id={id + "-description"} name="description" rows={4} maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
                    value={description} onChange={event => setDescription(event.target.value)}
                    aria-describedby={id + "-limit"} className="input w-full resize-y" />
                  <p id={id + "-limit"} className="mt-1 text-xs tabular-nums text-mist-500">
                    {description.length} / {PROJECT_DESCRIPTION_MAX_LENGTH} caractere. Lasă câmpul gol pentru a ascunde descrierea.
                  </p>
                </div>
              )}
              <div>
                <label htmlFor={id + "-image"} className="mb-2 block text-sm font-medium">
                  {project ? "Schimbă miniatura (opțional)" : "Schimbă logo-ul (opțional)"}
                </label>
                <img key={replacement?.src ?? item.image} src={replacement?.src ?? item.image}
                  alt={replacement ? "Previzualizare imagine nouă" : "Imagine publicată"}
                  className={project ? "mb-2 aspect-video w-52 rounded-lg border border-ink-700 object-cover object-top" : "mb-2 size-24 rounded-lg border border-ink-700 bg-white object-contain p-1"}
                  onError={replacement ? () => { selectImage(); setError("Imaginea selectată nu poate fi deschisă."); } : undefined} />
                <input ref={input} id={id + "-image"} type="file" name="image" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                  className="input w-full text-sm file:mr-2 file:rounded-md file:border-0 file:bg-signal/10 file:px-2 file:py-1 file:text-signal-bright"
                  aria-describedby={id + "-hint"} onChange={event => selectImage(event.target.files?.[0])} />
                <p id={id + "-hint"} className="mt-1.5 text-xs text-mist-500">JPG, PNG sau WebP, maximum 4 MB.</p>
                {replacement && (
                  <button type="button" className="py-2 text-sm text-signal underline" onClick={() => selectImage()}>Păstrează imaginea actuală</button>
                )}
              </div>
            </fieldset>
          ) : (
            <p className="break-words text-sm leading-6">
              {removing
                ? <>Se elimină doar prezentarea „<strong>{item.title}</strong>” de pe prima pagină și din portofoliul public. Site-ul clientului rămâne online. Îl poți restabili din „Site-uri șterse”.</>
                : <>„<strong>{item.title}</strong>” va fi din nou vizibil pe prima pagină și în portofoliul public.</>}
            </p>
          )}
        </div>
        <footer className="shrink-0 border-t border-ink-700 p-4">
          {error && <p role="alert" className="mb-3 text-sm text-state-error">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" disabled={pending} onClick={cancel}>Anulează</Button>
            <Button type="submit" variant={removing ? "danger" : "primary"} loading={pending} disabled={editing && !dirty}>
              {editing ? "Salvează" : removing ? "Șterge din portofoliu" : "Restabilește"}
            </Button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
