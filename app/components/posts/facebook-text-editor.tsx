import { useEffect, useId, useRef, useState } from "react";
import { Pencil, X } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PLATFORM_META } from "@/lib/platform-meta";

type Props = {
  postId: string;
  variantId: string;
  accountName: string;
  onSaved: (message: string, updatedAt: string) => void;
};

type Snapshot = { message: string; updatedAt: string };
type Phase = "closed" | "loading" | "editing" | "review" | "saving" | "error";
const limit = PLATFORM_META.FACEBOOK.charLimit!;

export function FacebookTextEditor({ postId, variantId, accountName, onSaved }: Props) {
  const endpoint = "/api/posts/" + encodeURIComponent(postId) + "/variants/" + encodeURIComponent(variantId) + "/facebook-text";
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>("closed");
  const [current, setCurrent] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const proposed = draft.trim();
  const changed = !!current && proposed !== current.message.trim();
  const valid = changed && !!proposed && proposed.length <= limit;
  const saving = phase === "saving";
  const reviewing = phase === "review" || saving;

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (phase === "closed" || phase === "loading" || phase === "saving") return;
    if (content.current) content.current.scrollTop = 0;
    heading.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (!changed && !saving) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed, saving]);

  function close() {
    if (saving || (changed && !window.confirm("Închizi editorul și renunți la textul propus?"))) return;
    request.current?.abort();
    request.current = null;
    dialog.current?.close();
    setCurrent(null);
    setDraft("");
    setPhase("closed");
  }

  // Reads may be cancelled. A failed write always requires a fresh read and a
  // new comparison before the owner can explicitly confirm another change.
  async function run(method: "GET" | "PATCH") {
    if (request.current) return;
    const writing = method === "PATCH";
    if (writing && (phase !== "review" || !reviewed || !current || !valid)) return;
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 45_000);
    setSaved(false);
    setError("");
    setPhase(writing ? "saving" : "loading");
    if (!dialog.current?.open) dialog.current?.showModal();
    const fallback = writing
      ? "Nu am putut confirma actualizarea. Verifică textul de pe Facebook înainte de a continua."
      : "Nu am putut încărca textul de pe Facebook. Verifică conexiunea și încearcă din nou.";

    let result: Snapshot;
    try {
      const response = await fetch(endpoint, {
        method,
        cache: "no-store",
        signal: controller.signal,
        ...(writing && current ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: proposed, previousMessage: current.message,
            expectedUpdatedAt: current.updatedAt, confirmed: true,
          }),
        } : {}),
      });
      const data = await response.json().catch(() => null);
      if (request.current !== controller) return;
      if (!response.ok || typeof data?.message !== "string" || typeof data?.updatedAt !== "string" || !data.updatedAt) {
        setError(typeof data?.error === "string" && data.error ? data.error : fallback);
        setPhase("error");
        return;
      }
      result = data;
    } catch {
      if (request.current === controller) {
        setError(fallback);
        setPhase("error");
      }
      return;
    } finally {
      window.clearTimeout(timer);
      if (request.current === controller) request.current = null;
    }

    if (!writing) {
      setCurrent(result);
      if (!current) setDraft(result.message);
      setPhase("editing");
      return;
    }
    dialog.current?.close();
    setCurrent(null);
    setDraft("");
    setPhase("closed");
    setSaved(true);
    onSaved(result.message, result.updatedAt);
  }

  return (
    <div>
      <Button type="button" variant="secondary" icon={<Pencil size={15} aria-hidden />}
        aria-haspopup="dialog" onClick={() => run("GET")}>Editează pe Facebook</Button>
      <p role="status" className="text-sm text-state-success">
        {saved && <>Textul a fost actualizat pe pagina Facebook „{accountName}”.</>}
      </p>
      <dialog ref={dialog} aria-labelledby={id} aria-describedby={id + "-page"}
        onCancel={event => { event.preventDefault(); close(); }}
        className="fixed inset-0 m-auto max-h-[calc(100dvh_-_24px)] w-[calc(100vw_-_24px)] max-w-2xl overflow-hidden rounded-2xl border border-ink-600 bg-ink-800 p-0 text-mist-100 shadow-floating backdrop:bg-slate-950/45">
        <div className="flex max-h-[calc(100dvh_-_28px)] flex-col">
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-ink-700 py-3 pl-4 pr-2">
            <div className="min-w-0">
              <h2 id={id} ref={heading} tabIndex={-1} className="font-display text-lg font-semibold outline-none">
                {reviewing ? "Verifică modificarea" : "Editează pe Facebook"}
              </h2>
              <p id={id + "-page"} className="mt-1 flex items-center gap-2 text-sm text-mist-500">
                <PlatformIcon platform="FACEBOOK" size={16} />
                <span className="line-clamp-2 [overflow-wrap:anywhere]">Pagina Facebook · <strong>{accountName}</strong></span>
              </p>
            </div>
            <button type="button" onClick={close} disabled={saving} aria-label="Închide editorul"
              className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-ink-900"><X size={18} aria-hidden /></button>
          </div>
          <div ref={content} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm leading-6">
            {phase === "loading" && <p role="status">Se citește textul publicat pe Facebook…</p>}
            {phase === "error" && (
              <>
                <p role="alert" className="text-state-error">{error}</p>
                {current && (
                  <>
                    <p>Textul propus este păstrat aici. Verificarea citește din nou postarea, fără să trimită modificări.</p>
                    <Message title="Textul propus" text={proposed} />
                  </>
                )}
              </>
            )}
            {phase === "editing" && current && (
              <>
                <p>Doar proprietarul poate modifica direct textul unei postări publicate. Imaginile, clipurile și postările de pe celelalte platforme rămân neschimbate.</p>
                <div>
                  <label htmlFor={id + "-draft"} className="mb-1.5 block font-semibold">Textul postării</label>
                  <textarea id={id + "-draft"} aria-describedby={id + "-count"} value={draft} rows={8}
                    className="input min-h-32 resize-y leading-6" onChange={event => setDraft(event.target.value)} />
                  <p id={id + "-count"} className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-mist-500">
                    <span>{!proposed ? "Scrie un text pentru postare." : !changed ? "Acest text apare deja pe Facebook." : "Modificarea așteaptă confirmarea."}</span>
                    <span className={proposed.length > limit ? "text-state-error" : "tabular-nums"}>{proposed.length} / {limit} caractere</span>
                  </p>
                </div>
              </>
            )}
            {reviewing && current && (
              <>
                <p>După confirmare, textul nou va înlocui imediat textul public al postării de pe pagina <strong className="[overflow-wrap:anywhere]">{accountName}</strong>.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Message title="Acum pe Facebook" text={current.message} />
                  <Message title="Textul nou" text={proposed} />
                </div>
                <label className="flex items-start gap-3 rounded-xl bg-signal-soft p-3 font-medium">
                  <input type="checkbox" className="mt-1 size-4 shrink-0 accent-signal" checked={reviewed}
                    disabled={saving} onChange={event => setReviewed(event.target.checked)} />
                  Am verificat textul nou și pagina pe care va apărea.
                </label>
              </>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink-700 p-3">
            {reviewing ? (
              <>
                <Button type="button" variant="secondary" disabled={saving} onClick={() => setPhase("editing")}>Înapoi la editare</Button>
                <Button type="button" loading={saving} disabled={!valid || !reviewed} onClick={() => run("PATCH")}>Confirm actualizarea pe Facebook</Button>
              </>
            ) : (
              <>
                <Button type="button" variant="secondary" onClick={close}>Anulează</Button>
                {phase === "error" && <Button type="button" onClick={() => run("GET")}>Verifică textul de pe Facebook</Button>}
                {phase === "editing" && <Button type="button" disabled={!valid} onClick={() => { setReviewed(false); setPhase("review"); }}>Compară textele</Button>}
              </>
            )}
          </div>
        </div>
      </dialog>
    </div>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <section className="min-w-0 rounded-xl border border-ink-700 bg-ink-900 p-3">
      <h3 className="font-semibold">{title}</h3>
      <p className="mb-2 text-xs tabular-nums text-mist-500">{text.length} caractere</p>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{text || "Fără text"}</p>
    </section>
  );
}
