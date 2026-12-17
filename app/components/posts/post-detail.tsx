"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { StatusBadge } from "@/app/components/ui/status-badge";
import { PLATFORM_META, PlatformKey } from "@/lib/platform-meta";
import { parseManualDraft } from "@/lib/manual-draft";
import { canRepresentInComposer, requiresReview, reviewFormatError } from "@/lib/editorial-format";
import { fromBucharestInput, toBucharestInput } from "@/lib/editorial-time";
import { PostReviewContent } from "./post-review-content";
import { FacebookTextEditor } from "./facebook-text-editor";

type Timestamp = Date | string;

export interface DetailVariant {
  id: string;
  facebookFeed?: boolean;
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
  campaignId: string | null;
  editorialApproval: unknown;
  title: string | null;
  status: string;
  scheduledAt: Timestamp | null;
  updatedAt: Timestamp;
  manualDraft: unknown;
  variants: DetailVariant[];
}

export interface PostDetailProps {
  post: DetailPost;
  canEdit: boolean;
  canApprove: boolean;
}

function formatDate(value: Timestamp) {
  return new Date(value).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "long", timeStyle: "short" });
}

function formatLabel(variant: DetailVariant) {
  if (variant.publishFormat === "STORY") return "Story";
  if (variant.publishFormat === "REEL") return "Reel";
  if (variant.mediaUrls.length < 2) return "Postare";
  return variant.platform === "FACEBOOK"
    ? `Postare cu ${variant.mediaUrls.length} fotografii`
    : `Carusel · ${variant.mediaUrls.length} imagini`;
}

export function PostDetail({ post: initialPost, canEdit, canApprove }: PostDetailProps) {
  const router = useRouter();
  const [post, setPost] = useState(initialPost);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [scheduleDraft, setScheduleDraft] = useState("");
  const [reschedOpen, setReschedOpen] = useState(false);
  const [acknowledgeStory, setAcknowledgeStory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isDraft = post.status === "DRAFT";
  const manual = parseManualDraft(post.manualDraft);
  const hasStory = post.variants.some((v) => v.publishFormat === "STORY");
  const hasOverrides = post.variants.some((v) => v.scheduledAt !== null);
  const review = !!post.editorialApproval || requiresReview(post.campaignId, post.variants);
  const locked = review && post.status === "SCHEDULED";
  const editable = canEdit && (isDraft || (post.status === "SCHEDULED" && !locked));
  const canPublishNow = canEdit && !manual && !isDraft && !review;
  const allPending = post.variants.length > 0 && post.variants.every(v => v.status === "PENDING" && !v.publishedAt);
  const supported = canRepresentInComposer(post.variants);
  const canCopy = canEdit && !manual && supported && post.status !== "PUBLISHING" &&
    post.variants.length > 0 && !post.variants.some(v => v.status === "PUBLISHING");
  const canRevise = canCopy && allPending && (isDraft || (post.status === "SCHEDULED" && canApprove));
  const formatError = isDraft && !manual ? post.variants.map(reviewFormatError).find(Boolean) : null;
  const showApproval = isDraft && canEdit && canApprove && !manual && allPending &&
    !formatError && !!post.scheduledAt && !editing && !reschedOpen;
  const proposedIso = reschedOpen && scheduleDraft ? fromBucharestInput(scheduleDraft) : null;
  const busy = saving || deleting || !!retrying;
  const alert = error && (
    <div role="alert" className="rounded-xl border border-state-error/30 bg-state-error/10 px-4 py-3 text-sm text-state-error">
      {error}
    </div>
  );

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
      setAcknowledgeStory(false);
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
    if (!showApproval || !post.scheduledAt || busy || (hasStory && !acknowledgeStory)) return;
    if (new Date(post.scheduledAt).getTime() <= Date.now()) {
      setError("Alege o dată viitoare înainte de a aproba programarea.");
      return;
    }
    const accounts = post.variants.map(v => `${PLATFORM_META[v.platform].label} · ${v.account.accountName} · ${formatLabel(v)}`).join("\n");
    const confirmText = [
      `Aprobi publicarea automată pentru ${formatDate(post.scheduledAt)} (ora României)?`,
      accounts,
      hasOverrides && "Această oră înlocuiește orele propuse pentru fiecare cont.",
      hasStory && "În Story se publică doar fișierul, fără text suplimentar sau elemente interactive.",
    ].filter(Boolean).join("\n\n");
    if (!confirm(confirmText)) return;
    return updatePost({
      scheduledAt: post.scheduledAt,
      approveSchedule: true,
      ...(hasStory ? { acknowledgeStory: true } : {}),
    });
  }

  function revokeApproval() {
    if (!locked || !canApprove || !allPending || busy) return;
    const message = post.editorialApproval
      ? "Retragi aprobarea pentru toate conturile acestei postări? Postarea revine la ciornă și va necesita o nouă aprobare."
      : "Readuci postarea la ciornă pentru verificare?";
    if (!confirm(message)) return;
    return updatePost({ revokeApproval: true });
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
    if (!canPublishNow || busy || editing || reschedOpen) return;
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
                setScheduleDraft(toBucharestInput(post.scheduledAt));
                setAcknowledgeStory(false);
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
                Data și ora României
                <input
                  type="datetime-local"
                  disabled={saving}
                  value={scheduleDraft}
                  onChange={(e) => setScheduleDraft(e.target.value)}
                  className="input mt-1"
                />
              </label>
              <button
                onClick={() => proposedIso && updatePost({ scheduledAt: proposedIso })}
                disabled={saving || !proposedIso}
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
              {scheduleDraft && !proposedIso && (
                <p role="alert" className="basis-full text-xs text-state-error">
                  Alege o oră validă în România. La schimbarea orei, unele ore lipsesc sau se repetă.
                </p>
              )}
            </div>
          )}
        </div>
        {canEdit && !editing && !reschedOpen && (
          <div className="flex flex-wrap gap-2">
            {canRevise && !busy && (
              <Link href={`/dashboard/posts/${post.id}/edit`} prefetch={false}
                className="inline-flex min-h-11 items-center rounded-xl bg-signal px-4 text-sm font-semibold text-white hover:bg-signal-bright">
                Editează postarea
              </Link>
            )}
            {editable && isDraft && (
              <button
                disabled={busy}
                onClick={() => { setError(null); setAcknowledgeStory(false); setEditing(true); }}
                className="rounded-lg border border-ink-600 hover:border-ink-500 text-mist-100 text-sm px-3 py-2 transition-colors"
              >
                {hasStory && post.variants.every(v => v.publishFormat === "STORY") ? "Editează notele" : "Editează textul"}
              </button>
            )}
            {canCopy && !busy && (
              <Link href={`/dashboard/posts/${post.id}/edit?copy=1`} prefetch={false}
                className="inline-flex min-h-11 items-center rounded-xl border border-signal/30 px-3 py-2 text-sm font-medium text-signal hover:bg-signal-soft">
                {canRevise ? "Duplică" : "Editează o copie"}
              </Link>
            )}
            {!locked && <button
              onClick={deletePost}
              disabled={busy}
              className="rounded-lg border border-state-error/30 text-state-error hover:bg-state-error/10 text-sm px-3 py-2 transition-colors disabled:opacity-50"
            >
              {deleting ? "Se șterge…" : "Șterge"}
            </button>}
          </div>
        )}
      </header>

      {isDraft && (
        <div className="rounded-xl border border-signal/20 bg-signal-soft px-4 py-3 text-sm text-mist-300">
          <p className="font-semibold text-mist-100">Publicarea automată este oprită.</p>
          <p className="mt-1">
            {manual
              ? "Pentru LinkedIn, copiază textul și salvează imaginea originală. Publicarea se face manual."
              : !canApprove
                ? "Doar proprietarul desemnat poate aproba programarea."
                : post.scheduledAt
                  ? "Verifică materialele și ora propusă. Programarea se activează doar după confirmarea ta."
                  : "Propune o dată, apoi verifică materialele și aprobă programarea."}
          </p>
          {formatError && <p className="mt-2 text-state-error">{formatError}</p>}
        </div>
      )}

      {locked && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-signal/20 bg-signal-soft px-4 py-3 text-sm">
          <div className="min-w-0 flex-1 basis-64">
            <p className="font-semibold text-mist-100">
              {post.editorialApproval ? "Publicarea automată este activă." : "Lipsește aprobarea pentru publicare."}
            </p>
            <p className="mt-1 text-mist-300">
              {allPending
                ? post.editorialApproval
                  ? "Dacă salvezi modificări, postarea revine la ciornă și va avea nevoie de o nouă aprobare."
                  : "Readu postarea la ciornă pentru a o verifica și aproba."
                : "Procesarea a început. Verifică starea fiecărui cont mai jos."}
            </p>
          </div>
          {canApprove && allPending && (
            <button type="button" disabled={busy} onClick={revokeApproval}
              className="rounded-lg border border-signal/30 px-3 py-2 font-semibold text-signal-bright hover:bg-ink-800 disabled:opacity-50">
              {saving ? "Se retrage…" : post.editorialApproval ? "Retrage aprobarea" : "Readu la ciornă"}
            </button>
          )}
        </div>
      )}

      {!showApproval && !editing && alert}
      {canEdit && !supported && (
        <p className="text-sm text-mist-300">Editorul complet acceptă un cont pe platformă și un format comun pentru Facebook și Instagram.</p>
      )}
      {canCopy && post.status === "PUBLISHED" && (
        <p className="text-sm text-mist-300">Pentru alte imagini, conturi sau formate, editează o copie. Originalul rămâne publicat.</p>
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
                <div className="flex flex-wrap items-center gap-3">
                  {!isDraft && <StatusBadge status={variant.status} />}
                  {canApprove && canEdit && variant.facebookFeed && !busy && (
                    <FacebookTextEditor postId={post.id} variantId={variant.id} accountName={variant.account.accountName}
                      onSaved={(message, updatedAt) => {
                        setPost(current => ({ ...current, updatedAt, variants: current.variants.map(v =>
                          v.id === variant.id ? { ...v, content: message } : v) }));
                      }} />
                  )}
                </div>
              </div>

              <PostReviewContent
                label={meta.label}
                story={variant.publishFormat === "STORY"}
                text={drafts[variant.id] ?? variant.content}
                mediaUrls={variant.mediaUrls}
                onEdit={editing ? (value) => setDrafts((prev) => ({ ...prev, [variant.id]: value })) : undefined}
                saving={saving}
              />

              {!isDraft && variant.status === "FAILED" && variant.errorLog && (
                <div className="mt-3 rounded-lg bg-state-error/10 border border-state-error/30 px-3 py-2">
                  <p className="text-xs text-state-error">{variant.errorLog}</p>
                  {canPublishNow && <button
                    onClick={() => publishNowVariant(variant.id)}
                    disabled={busy || editing || reschedOpen}
                    className="text-xs text-signal-bright font-medium hover:underline mt-1.5 disabled:opacity-50"
                  >
                    {retrying === variant.id ? "Se publică…" : "Publică acum"}
                  </button>}
                </div>
              )}

              {!isDraft && variant.status === "PENDING" && (canPublishNow || variant.errorLog) && (
                <div
                  className={`mt-3 rounded-lg px-3 py-2 ${
                    variant.retryCount > 0
                      ? "bg-state-warning/10 border border-state-warning/30"
                      : "bg-ink-900 border border-ink-700"
                  }`}
                >
                  {variant.errorLog && <p className="text-xs text-mist-500">{variant.errorLog}</p>}
                  {canPublishNow && <button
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

      {(showApproval || editing) && alert}

      {showApproval && post.scheduledAt && (
        <div className="space-y-4 rounded-2xl border border-signal/25 bg-ink-800 p-4 text-sm sm:p-5">
          {hasStory && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-signal-soft p-3 text-mist-100">
              <input
                type="checkbox"
                checked={acknowledgeStory}
                disabled={busy}
                onChange={event => setAcknowledgeStory(event.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-signal"
              />
              <span>
                Accept ca în Story să apară doar imaginea sau clipul, fără text suplimentar, sondaje, întrebări interactive sau linkuri active.
              </span>
            </label>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-semibold text-mist-100">{formatDate(post.scheduledAt)} (ora României)</p>
              <p className="mt-1 text-mist-500 [overflow-wrap:anywhere]">
                {post.variants.map(v => `${PLATFORM_META[v.platform].label} · ${v.account.accountName}`).join(" / ")}
              </p>
              {hasOverrides && <p className="mt-1 text-mist-300">Această oră va înlocui orele propuse pentru fiecare cont.</p>}
            </div>
            <button
              type="button"
              disabled={busy || (hasStory && !acknowledgeStory)}
              onClick={approveSchedule}
              className="rounded-xl bg-signal px-4 py-3 text-sm font-semibold text-white hover:bg-signal-bright disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Se salvează…" : "Aprobă și programează"}
            </button>
          </div>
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
