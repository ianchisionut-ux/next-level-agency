"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { StatusBadge } from "@/app/components/ui/status-badge";
import { PLATFORM_META, PlatformKey } from "@/lib/platform-meta";
import { parseManualDraft } from "@/lib/manual-draft";
import { PostReviewContent } from "./post-review-content";

type Timestamp = Date | string;

export interface DetailVariant {
  id: string;
  platform: PlatformKey;
  publishFormat: string;
  content: string;
  mediaUrls: string[];
  status: string;
  errorLog: string | null;
  retryCount: number;
  scheduledAt: Timestamp | null;
  publishedAt: Timestamp | null;
  account: { accountName: string };
}

export interface DetailPost {
  id: string;
  title: string | null;
  status: string;
  scheduledAt: Timestamp | null;
  updatedAt: Timestamp;
  manualDraft: unknown;
  variants: DetailVariant[];
}

const EDITABLE_STATUSES = ["DRAFT", "SCHEDULED"];

// Formateaza un ISO string in formatul cerut de <input type="datetime-local">
// (YYYY-MM-DDTHH:mm), in fusul orar local al browserului, nu UTC.
function toDatetimeLocalValue(iso: Timestamp | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDate(value: Timestamp) {
  return new Date(value).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "long", timeStyle: "short" });
}

function formatLabel(variant: DetailVariant) {
  if (variant.publishFormat === "STORY") return "Story";
  if (variant.publishFormat === "REEL") return "Reel";
  return variant.mediaUrls.length > 1 ? "Carusel" : "Postare";
}

export function PostDetail({ post: initialPost, canEdit }: { post: DetailPost; canEdit: boolean }) {
  const router = useRouter();
  const [post, setPost] = useState(initialPost);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [scheduleDraft, setScheduleDraft] = useState("");
  const [reschedOpen, setReschedOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isDraft = post.status === "DRAFT";
  const manual = parseManualDraft(post.manualDraft);
  const hasStory = post.variants.some((v) => v.publishFormat === "STORY");
  const manualOnly = !!manual || hasStory || post.variants.some((v) => v.mediaUrls.length > 1);
  const editable = canEdit && EDITABLE_STATUSES.includes(post.status);
  const canApprove = editable && isDraft && !manualOnly && post.variants.length > 0;
  const busy = saving || deleting || !!retrying;

  async function updatePost(changes: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/posts/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...changes, expectedUpdatedAt: post.updatedAt }),
      });
      const data = await res.json();
      if (!res.ok || !data.post) throw new Error(data.error || "Eroare la salvare");
      setPost(data.post);
      setReschedOpen(false);
      setEditing(false);
      setDrafts({});
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Eroare la salvare");
    } finally {
      setSaving(false);
    }
  }

  function saveEdits() {
    if (manual) return updatePost({ manualContent: drafts.manual ?? manual.content });
    return updatePost({
      variants: post.variants.map((v) => ({
        id: v.id,
        content: drafts[v.id] ?? v.content,
        mediaUrls: v.mediaUrls,
        scheduledAt: v.scheduledAt,
      })),
    });
  }

  function approveSchedule() {
    if (!canApprove || !post.scheduledAt || editing || reschedOpen || busy) return;
    if (new Date(post.scheduledAt).getTime() <= Date.now()) {
      setError("Alege o dată viitoare înainte de a aproba programarea.");
      return;
    }
    const accounts = post.variants.map((v) => `${PLATFORM_META[v.platform].label} · ${v.account.accountName}`).join("\n");
    if (!confirm(`Activezi publicarea automată începând cu ${formatDate(post.scheduledAt)} (ora României)?\n\n${accounts}`)) return;
    return updatePost({ scheduledAt: post.scheduledAt, approveSchedule: true });
  }

  function duplicatePost() {
    // Refolosim exact acelasi format de "ciorna" pe care Composer-ul il
    // citeste deja (localStorage) - nu a fost nevoie de niciun cod nou in
    // Composer, doar sa scriem in acelasi format.
    const firstVariant = post.variants[0];
    if (!firstVariant) return;

    const perPlatform: Record<string, { content: string; mediaUrls: string[]; scheduledAt: string }> = {};
    for (const v of post.variants) {
      perPlatform[v.platform] = { content: v.content, mediaUrls: v.mediaUrls, scheduledAt: "" };
    }

    const draft = {
      useSameContent: false,
      sharedContent: firstVariant.content,
      sharedMedia: firstVariant.mediaUrls,
      contentTags: [],
      perPlatform,
      scheduledAt: "",
      savedAt: Date.now(),
    };

    try {
      localStorage.setItem("signal_compose_draft", JSON.stringify(draft));
    } catch {
      // ignoram - in cel mai rau caz nu se precompleteaza
    }
    router.push("/dashboard/compose");
  }

  async function deletePost() {
    if (!confirm("Sigur vrei să ștergi această postare din NextLevel? Dacă este deja publicată, va rămâne pe rețeaua socială.")) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/posts/${post.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Eroare la ștergere");
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Eroare la ștergere");
      setDeleting(false);
    }
  }

  async function publishNowVariant(variantId: string) {
    if (isDraft || !canEdit || busy || editing || reschedOpen) return;
    setRetrying(variantId);
    setError(null);
    try {
      const res = await fetch(`/api/posts/${post.id}/variants/${variantId}/retry`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Publicarea a eșuat");

      // Rezultatul poate fi succes (PUBLISHED) sau eșec din nou (FAILED/PENDING) -
      // reincarcam postarea reala, nu presupunem starea local.
      const fresh = await fetch(`/api/posts/${post.id}`).then((r) => r.json());
      if (fresh.post) setPost(fresh.post);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Publicarea a eșuat");
    } finally {
      setRetrying(null);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 pr-5">
        <div className="min-w-0 flex-1 basis-80">
          <div className="mb-1 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-xl font-semibold [overflow-wrap:anywhere] sm:text-2xl">{post.title || "Detalii postare"}</h1>
            <StatusBadge status={post.status} />
          </div>
          <p className="text-sm text-mist-500">
            {post.scheduledAt
              ? `${isDraft ? "Dată propusă" : "Data programării"} · ${formatDate(post.scheduledAt)} (ora României)`
              : isDraft ? "Fără dată propusă" : "Fără programare"}
          </p>
          {editable && !editing && !reschedOpen && (
            <button
              disabled={busy}
              onClick={() => {
                setError(null);
                setScheduleDraft(toDatetimeLocalValue(post.scheduledAt));
                setReschedOpen(true);
              }}
              className="mt-1 py-1 text-sm font-medium text-signal-bright hover:underline"
            >
              {isDraft ? (post.scheduledAt ? "Schimbă data propusă" : "Propune o dată") : "Reprogramează"}
            </button>
          )}
          {reschedOpen && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="min-w-0 text-xs text-mist-500">
                Data și ora locală a dispozitivului
                <input
                  type="datetime-local"
                  disabled={saving}
                  value={scheduleDraft}
                  onChange={(e) => setScheduleDraft(e.target.value)}
                  className="input mt-1"
                />
              </label>
              <button
                onClick={() => updatePost({ scheduledAt: new Date(scheduleDraft).toISOString() })}
                disabled={saving || !Number.isFinite(Date.parse(scheduleDraft))}
                className="rounded-lg bg-signal px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-signal-bright disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? "Se salvează…" : isDraft ? "Salvează propunerea" : "Salvează programarea"}
              </button>
              <button
                disabled={saving}
                onClick={() => setReschedOpen(false)}
                className="rounded-lg border border-ink-600 px-3 py-1.5 text-xs font-semibold text-mist-500 hover:text-mist-100"
              >
                Anulează
              </button>
            </div>
          )}
        </div>
        {canEdit && !editing && !reschedOpen && (
          <div className="flex flex-wrap gap-2">
            {editable && (
              <button
                disabled={busy}
                onClick={() => { setError(null); setEditing(true); }}
                className="rounded-lg border border-ink-600 hover:border-ink-500 text-mist-100 text-sm px-3 py-2 transition-colors"
              >
                Editează textul
              </button>
            )}
            {!manual && (!isDraft || !manualOnly) && post.variants.length > 0 && (
              <button
                disabled={busy}
                onClick={duplicatePost}
                className="rounded-lg border border-signal/30 text-signal-bright hover:bg-signal-soft text-sm px-3 py-2 transition-colors"
              >
                Duplică
              </button>
            )}
            <button
              onClick={deletePost}
              disabled={busy}
              className="rounded-lg border border-state-error/30 text-state-error hover:bg-state-error/10 text-sm px-3 py-2 transition-colors disabled:opacity-50"
            >
              {deleting ? "Se șterge…" : "Șterge"}
            </button>
          </div>
        )}
      </header>

      {isDraft && (
        <div className="rounded-xl border border-signal/20 bg-signal-soft px-4 py-3 text-sm text-mist-300">
          <p className="font-semibold text-mist-100">Publicarea automată este oprită.</p>
          <p className="mt-1">
            {manual
              ? "Pentru LinkedIn, copiază textul și salvează imaginea originală. Publicarea se face manual."
              : hasStory
                ? "Pentru Story, salvează imaginea și adaugă elementele interactive direct în aplicația rețelei înainte de publicare."
                : manualOnly
                  ? "Pentru carusel, salvează imaginile în ordinea afișată și publică-le împreună direct în aplicația rețelei."
                  : "Poți verifica textul și materialele. Modificarea datei păstrează postarea ca ciornă."}
          </p>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-state-error/30 bg-state-error/10 px-4 py-3 text-sm text-state-error">
          {error}
        </div>
      )}

      <div className="space-y-4">
        {manual && (
          <section className="rounded-2xl border border-ink-700 bg-ink-800 p-4 shadow-card sm:p-5">
            <h2 className="mb-4 text-sm font-semibold">LinkedIn · Publicare manuală</h2>
            <PostReviewContent
              label="LinkedIn"
              text={drafts.manual ?? manual.content}
              mediaUrls={manual.mediaUrls}
              onEdit={editing ? (value) => setDrafts({ manual: value }) : undefined}
              saving={saving}
            />
          </section>
        )}
        {post.variants.map((variant) => {
          const meta = PLATFORM_META[variant.platform];
          return (
            <div key={variant.id} className="rounded-2xl border border-ink-700 bg-ink-800 p-4 shadow-card sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <PlatformIcon platform={variant.platform} size={18} />
                  <h2 className="text-sm font-semibold">{meta.label} · {formatLabel(variant)}</h2>
                  <span className="text-xs text-mist-500 [overflow-wrap:anywhere]">{variant.account.accountName}</span>
                </div>
                {!isDraft && <StatusBadge status={variant.status} />}
              </div>

              <PostReviewContent
                label={meta.label}
                text={drafts[variant.id] ?? variant.content}
                mediaUrls={variant.mediaUrls}
                onEdit={editing ? (value) => setDrafts((prev) => ({ ...prev, [variant.id]: value })) : undefined}
                saving={saving}
              />

              {!isDraft && variant.status === "FAILED" && variant.errorLog && (
                <div className="mt-3 rounded-lg bg-state-error/10 border border-state-error/30 px-3 py-2">
                  <p className="text-xs text-state-error">{variant.errorLog}</p>
                  {canEdit && <button
                    onClick={() => publishNowVariant(variant.id)}
                    disabled={busy || editing || reschedOpen}
                    className="text-xs text-signal-bright font-medium hover:underline mt-1.5 disabled:opacity-50"
                  >
                    {retrying === variant.id ? "Se publică…" : "Publică acum"}
                  </button>}
                </div>
              )}

              {/* Statusul ramane "PENDING" (nu "FAILED") atat timp cat mai
                  sunt reincercari automate disponibile (max 3) - fara asta,
                  o eroare reala ar parea ca "asteapta", fara nicio explicatie,
                  pana la a 3-a incercare esuata. */}
              {!isDraft && variant.status === "PENDING" && (canEdit || variant.errorLog) && (
                <div
                  className={`mt-3 rounded-lg px-3 py-2 ${
                    variant.retryCount > 0
                      ? "bg-state-warning/10 border border-state-warning/30"
                      : "bg-ink-900 border border-ink-700"
                  }`}
                >
                  {variant.retryCount > 0 && variant.errorLog && (
                    <>
                      <p className="text-xs text-state-warning font-medium">
                        A eșuat de {variant.retryCount} {variant.retryCount === 1 ? "dată" : "ori"} — se reîncearcă
                        automat (max 3 încercări).
                      </p>
                      <p className="text-xs text-mist-500 mt-1">{variant.errorLog}</p>
                    </>
                  )}
                  {canEdit && <button
                    onClick={() => publishNowVariant(variant.id)}
                    disabled={busy || editing || reschedOpen}
                    className="text-xs text-signal-bright font-medium hover:underline mt-1.5 disabled:opacity-50"
                  >
                    {retrying === variant.id ? "Se publică…" : "Publică acum"}
                  </button>}
                </div>
              )}

              {variant.status === "PUBLISHED" && variant.publishedAt && (
                <p className="text-xs text-mist-500 mt-2">
                  Publicat {formatDate(variant.publishedAt)} (ora României)
                </p>
              )}
            </div>
          );
        })}
      </div>

      {canApprove && post.scheduledAt && !editing && !reschedOpen && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-mist-500">Confirmarea activează publicarea pe toate conturile de mai sus.</p>
          <button
            disabled={busy}
            onClick={approveSchedule}
            className="rounded-xl bg-signal px-4 py-3 text-sm font-semibold text-white hover:bg-signal-bright disabled:opacity-50"
          >
            {saving ? "Se salvează…" : "Aprobă și programează"}
          </button>
        </div>
      )}

      {editing && (
        <div className="flex gap-3">
          <button
            disabled={saving}
            onClick={() => {
              setEditing(false);
              setDrafts({});
              setError(null);
            }}
            className="flex-1 rounded-xl border border-ink-600 hover:border-ink-500 text-mist-100 text-sm font-medium py-3 transition-colors"
          >
            Anulează
          </button>
          <button
            onClick={saveEdits}
            disabled={saving}
            className="flex-1 rounded-xl bg-signal hover:bg-signal-bright text-white text-sm font-medium py-3 transition-colors disabled:opacity-50"
          >
            {saving ? "Se salvează…" : "Salvează modificările"}
          </button>
        </div>
      )}
    </div>
  );
}
