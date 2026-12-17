"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PLATFORM_META, PLATFORM_ORDER, PlatformKey } from "@/lib/platform-meta";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { PlatformPreview } from "@/app/components/composer/platform-preview";
import { EmojiPicker } from "@/app/components/composer/emoji-picker";
import { DictationButton } from "@/app/components/composer/dictation-button";
import { MediaUploader } from "@/app/components/composer/media-uploader";
import { requiresReview, reviewFormatError } from "@/lib/editorial-format";
import { fromBucharestInput, toBucharestInput } from "@/lib/editorial-time";

export interface ComposerAccount {
  id: string;
  platform: PlatformKey;
  accountName: string;
}

export interface ComposerEditor {
  id: string;
  mode: "edit" | "copy";
  expectedUpdatedAt: string;
  title: string;
  proposedAt: string | null;
  scheduled: boolean;
  overrides: boolean;
  useSameContent: boolean;
  campaigns: { id: string; name: string }[];
  variants: {
    platform: PlatformKey; accountId: string; content: string; mediaUrls: string[];
    contentTags: string[]; publishFormat: string; settings: unknown;
  }[];
}

interface VariantState {
  content: string;
  mediaUrls: string[];
  scheduledAt: string; // datetime-local override, empty = use global
}

function isVideoUrl(url: string): boolean {
  return /\.(mp4|mov)(?:[?#]|$)/i.test(url);
}

function isMeta(platform: PlatformKey) {
  return platform === "FACEBOOK" || platform === "INSTAGRAM";
}

type BestTime = { day: number; hour: number; label: string };

function nextSuggestedTime(hint: BestTime) {
  // Do weekday arithmetic on Bucharest wall-clock fields, irrespective of the device zone.
  const today = toBucharestInput(new Date());
  const date = new Date(today + "Z");
  date.setUTCDate(date.getUTCDate() + (hint.day - date.getUTCDay() + 7) % 7);
  date.setUTCHours(hint.hour, 0, 0, 0);
  const value = () => date.toISOString().slice(0, 16);
  if (value() <= today || !fromBucharestInput(value())) date.setUTCDate(date.getUTCDate() + 7);
  return value();
}

type PublishFormat = "POST" | "STORY" | "REEL";

interface TikTokCreatorInfo {
  creator_nickname?: string;
  privacy_level_options: string[];
  comment_disabled: boolean;
  duet_disabled: boolean;
  stitch_disabled: boolean;
  max_video_post_duration_sec?: number;
}

interface TikTokSettings {
  privacyLevel: string;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  commercialDisclosure: boolean;
  brandContentToggle: boolean;
  brandOrganicToggle: boolean;
  isAigc: boolean;
}

/**
 * Selector explicit Postare / Poveste / Reel, exact ca in Meta Business Suite.
 * "Reel" e disponibil doar cu video atasat (Instagram/Facebook nu accepta
 * poze ca Reel). "Poveste" merge cu poza sau video.
 */
function FormatSelector({
  value,
  onChange,
  hasVideo,
}: {
  value: PublishFormat;
  onChange: (v: PublishFormat) => void;
  hasVideo: boolean;
}) {
  const options: { key: PublishFormat; label: string; disabled?: boolean }[] = [
    { key: "POST", label: "Postare" },
    { key: "STORY", label: "Story" },
    { key: "REEL", label: "Reel", disabled: !hasVideo },
  ];

  return (
    <div className="flex items-center gap-1 rounded-lg border border-ink-600 bg-ink-900 p-0.5">
      {options.map((opt) => (
        <button
          key={opt.key}
          type="button"
          aria-pressed={opt.key === value}
          disabled={opt.disabled}
          onClick={() => onChange(opt.key)}
          title={opt.disabled ? "Necesită un video atașat" : undefined}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
            value === opt.key && !opt.disabled
              ? "bg-signal text-white"
              : "text-mist-400 hover:text-mist-100"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function Composer({
  accounts,
  workspaceId,
  suggestedHashtags = [],
  suggestedKeywords = [],
  bestTimeHint = null,
  campaignId = null,
  campaignName = null,
  editor,
}: {
  accounts: ComposerAccount[];
  workspaceId: string;
  suggestedHashtags?: string[];
  suggestedKeywords?: string[];
  bestTimeHint?: BestTime | null;
  campaignId?: string | null;
  campaignName?: string | null;
  editor?: ComposerEditor;
}) {
  const router = useRouter();
  const availablePlatforms = useMemo(
    () => PLATFORM_ORDER.filter((p) => accounts.some((a) => a.platform === p)),
    [accounts]
  );

  const originals = editor?.variants ?? [];
  const first = originals[0];
  const initialPlatforms = editor ? originals.map(v => v.platform) : campaignId ? availablePlatforms.filter(isMeta) : availablePlatforms;
  const [title, setTitle] = useState(editor?.title ?? "");
  const [campaign, setCampaign] = useState(campaignId);
  const [destinations, setDestinations] = useState<Record<string, string>>(() =>
    Object.fromEntries(originals.map(v => [v.platform, v.accountId])));
  function accountFor(platform: PlatformKey) {
    const id = destinations[platform];
    return accounts.find(a => a.platform === platform && (!id || id === a.id));
  }
  const [confirmUnschedule, setConfirmUnschedule] = useState(false);
  const [selected, setSelected] = useState<Set<PlatformKey>>(() => new Set(initialPlatforms));
  const [useSameContent, setUseSameContent] = useState(() => !editor || (editor.useSameContent &&
    originals.every(v => v.content === first.content && JSON.stringify(v.mediaUrls) === JSON.stringify(first.mediaUrls))));
  const [sharedContent, setSharedContent] = useState(first?.content ?? "");
  const originalTags = [...new Set(originals.flatMap(v => v.contentTags))];
  const CONTENT_TAG_OPTIONS = [...new Set(["Educațional", "Promoțional", "Behind the scenes", "Testimonial", "Anunț", "Distractiv", ...originalTags])];
  const [contentTags, setContentTags] = useState<string[]>(originalTags);
  const [sharedMedia, setSharedMedia] = useState<string[]>(first?.mediaUrls ?? []);
  const [activeTab, setActiveTab] = useState<PlatformKey | null>(initialPlatforms[0] ?? null);
  const [perPlatform, setPerPlatform] = useState<Record<string, VariantState>>(() => Object.fromEntries(
    originals.map(v => [v.platform, { content: v.content, mediaUrls: v.mediaUrls, scheduledAt: "" }])
  ));
  const [scheduledAt, setScheduledAt] = useState(() => toBucharestInput(editor?.proposedAt ?? null));
  const originalFormat = originals.find(v => isMeta(v.platform))?.publishFormat;
  const [publishFormat, setPublishFormat] = useState<PublishFormat>(originalFormat === "STORY" || originalFormat === "REEL" ? originalFormat : "POST");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dictating, setDictating] = useState(false);
  const dictatingRef = useRef(false);
  const sharedTextarea = useRef<HTMLTextAreaElement>(null);
  const platformTextarea = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [tiktokCreator, setTikTokCreator] = useState<TikTokCreatorInfo | null>(null);
  const [tiktokLoading, setTikTokLoading] = useState(false);
  const previousSettings = originals.find(v => v.platform === "TIKTOK")?.settings as Partial<TikTokSettings> | undefined;
  const [tiktokSettings, setTikTokSettings] = useState<TikTokSettings>({
    privacyLevel: previousSettings?.privacyLevel ?? "",
    allowComment: previousSettings?.allowComment === true,
    allowDuet: previousSettings?.allowDuet === true,
    allowStitch: previousSettings?.allowStitch === true,
    commercialDisclosure: previousSettings?.commercialDisclosure === true,
    brandContentToggle: previousSettings?.brandContentToggle === true,
    brandOrganicToggle: previousSettings?.brandOrganicToggle === true,
    isAigc: previousSettings?.isAigc === true,
  });
  const [tiktokConsent, setTikTokConsent] = useState(false);

  function dictationActivity(active: boolean) {
    dictatingRef.current = active;
    setDictating(active);
  }

  const tiktokAccount = selected.has("TIKTOK") ? accountFor("TIKTOK") : undefined;
  useEffect(() => {
    if (!tiktokAccount) return;
    setTikTokLoading(true);
    fetch(`/api/accounts/${tiktokAccount.id}/tiktok-creator-info`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Nu am putut citi opțiunile TikTok");
        const creator = data.creator as TikTokCreatorInfo;
        setTikTokCreator(creator);
        setTikTokSettings((prev) => ({
          ...prev,
          privacyLevel: creator.privacy_level_options?.includes(prev.privacyLevel) ? prev.privacyLevel : "",
        }));
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Eroare TikTok"))
      .finally(() => setTikTokLoading(false));
  }, [tiktokAccount?.id]);

  const activePlatforms = availablePlatforms.filter((p) => selected.has(p));
  const hasMeta = activePlatforms.some(isMeta);
  const story = hasMeta && publishFormat === "STORY";
  const entries = activePlatforms.map(platform => {
    const { content, mediaUrls } = useSameContent
      ? { content: sharedContent, mediaUrls: sharedMedia }
      : getVariant(platform);
    return {
      platform, content, mediaUrls,
      publishFormat: !isMeta(platform) || (publishFormat === "REEL" && !mediaUrls.some(isVideoUrl))
        ? "POST" as const : publishFormat,
    };
  });
  const gallery = entries.some(v => isMeta(v.platform) && v.mediaUrls.length > 1);
  const review = !!editor || requiresReview(campaignId, entries);
  const mixedDestinations = (story || gallery) && activePlatforms.some(p => !isMeta(p));
  const hasIgnoredOverrides = editor?.overrides || (review && activePlatforms.some(p => getVariant(p).scheduledAt));
  const missingAccounts = [...selected].filter(p => !accountFor(p));

  function togglePlatform(p: PlatformKey) {
    if (editor && !selected.has(p) && !perPlatform[p]) {
      updateVariant(p, { content: sharedContent, mediaUrls: sharedMedia });
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
    if (!activeTab || activeTab === p) {
      const remaining = availablePlatforms.filter((x) => (selected.has(x) ? x !== p : x === p));
      setActiveTab(remaining[0] ?? null);
    }
  }

  function toggleShared() {
    if (editor && useSameContent) {
      setPerPlatform(prev => ({ ...prev, ...Object.fromEntries(activePlatforms.map(p =>
        [p, { content: sharedContent, mediaUrls: sharedMedia, scheduledAt: "" }])) }));
    } else if (editor && activeTab) {
      const source = getVariant(activeTab);
      const differs = activePlatforms.some(p => getVariant(p).content !== source.content ||
        JSON.stringify(getVariant(p).mediaUrls) !== JSON.stringify(source.mediaUrls));
      if (differs && !confirm(`Folosești textul și imaginile de pe ${PLATFORM_META[activeTab].label} pentru toate platformele selectate?`)) return;
      setSharedContent(source.content);
      setSharedMedia(source.mediaUrls);
    }
    setUseSameContent(v => !v);
  }

  function getVariant(p: PlatformKey): VariantState {
    return perPlatform[p] ?? { content: "", mediaUrls: [], scheduledAt: "" };
  }

  function updateVariant(p: PlatformKey, patch: Partial<VariantState>) {
    setPerPlatform(prev => ({
      ...prev,
      [p]: { ...(prev[p] ?? { content: "", mediaUrls: [], scheduledAt: "" }), ...patch },
    }));
  }

  // Adaugă textul (hashtag sau cuvânt cheie) la finalul conținutului activ -
  // fie textarea comună (dacă "același conținut" e pornit), fie cea a
  // platformei curent selectate.
  function insertIntoActiveContent(text: string) {
    if (useSameContent) {
      setSharedContent((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    } else if (activeTab) {
      const current = getVariant(activeTab).content;
      updateVariant(activeTab, { content: current.trim() ? `${current.trim()} ${text}` : text });
    }
  }

  async function handleUpload(files: File[], target: "shared" | PlatformKey) {
    if (uploading || submitting || !files.length) return;
    const current = target === "shared" ? sharedMedia : getVariant(target).mediaUrls;
    const meta = target === "shared" ? hasMeta : isMeta(target);
    if (meta && current.length + files.length > (story ? 1 : 10)) {
      const message = story ? "Un Story conține un singur fișier." : "Poți încărca cel mult 10 fotografii.";
      setError(message);
      return message;
    }
    if (meta && current.length + files.length > 1 &&
        (files.some(file => file.type !== "image/jpeg" || !/\.jpe?g$/i.test(file.name)) ||
         current.some(url => !/\.jpe?g(?:[?#]|$)/i.test(url)))) {
      const message = "Pentru un carusel sau o galerie alege între 2 și 10 fotografii JPEG.";
      setError(message);
      return message;
    }
    setUploading(true);
    setError(null);
    try {
      // Upload direct din browser catre Vercel Blob - fisierul NU mai trece
      // prin serverul nostru, deci nu exista limita de marime (~4.5MB) care
      // dadea eroarea "Request Entity Too Large" la fisiere video mai mari.
      const { upload } = await import("@vercel/blob/client");
      let next = current;
      for (const file of files) {
        const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov" } as Record<string, string>)[file.type];
        if (editor && !ext) throw new Error("Folosește o imagine JPEG, PNG, WebP sau un clip MP4/MOV.");
        const path = editor ? `post-edits/${workspaceId}/${crypto.randomUUID()}.${ext}` : file.name;
        const blob = await upload(path, file, {
          access: "public",
          handleUploadUrl: "/api/media/upload",
        });
        next = [...next, blob.url];
        if (target === "shared") setSharedMedia(next);
        else updateVariant(target, { mediaUrls: next });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Eroare la upload";
      setError(message);
      return message;
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(publishNow: boolean) {
    if (submitting || uploading || dictatingRef.current || (publishNow && review)) return;
    setError(null);
    if (missingAccounts.length > 0) {
      setError("Alege un cont activ sau elimină destinațiile deconectate.");
      return;
    }
    if (editor?.scheduled && !confirmUnschedule) {
      setError("Confirmă retragerea programării înainte de salvare.");
      return;
    }
    if (activePlatforms.length === 0) {
      setError("Alege cel puțin o platformă.");
      return;
    }
    if (mixedDestinations) {
      setError("Pentru carusele și Story-uri alege doar conturile Facebook și Instagram.");
      return;
    }
    for (const entry of review ? entries : []) {
      const problem = reviewFormatError(entry);
      if (problem) {
        setError(`${PLATFORM_META[entry.platform].label} · ${problem}`);
        return;
      }
    }
    const proposal = review && scheduledAt ? fromBucharestInput(scheduledAt) : undefined;
    if (proposal === null) {
      setError("Alege o oră validă în România, în afara intervalului de schimbare a orei.");
      return;
    }
    if (selected.has("TIKTOK") && !tiktokSettings.privacyLevel) {
      setError("Așteaptă încărcarea opțiunilor TikTok și alege vizibilitatea postării.");
      return;
    }
    if (selected.has("TIKTOK")) {
      const tiktokMedia = useSameContent ? sharedMedia : getVariant("TIKTOK").mediaUrls;
      if (!tiktokMedia.some(isVideoUrl)) {
        setError("TikTok Direct Post necesită un videoclip MP4 sau MOV.");
        return;
      }
      if (!tiktokConsent) {
        setError("Confirmă declarația TikTok privind utilizarea muzicii înainte de publicare.");
        return;
      }
      if (tiktokSettings.commercialDisclosure && !tiktokSettings.brandOrganicToggle && !tiktokSettings.brandContentToggle) {
        setError("Indică dacă promovezi propria afacere, o terță parte sau ambele.");
        return;
      }
      if (tiktokSettings.brandContentToggle && tiktokSettings.privacyLevel === "SELF_ONLY") {
        setError("Conținutul de brand nu poate avea vizibilitatea Only me.");
        return;
      }
      if (tiktokCreator?.max_video_post_duration_sec) {
        const duration = await new Promise<number>((resolve, reject) => {
          const video = document.createElement("video");
          video.preload = "metadata";
          video.onloadedmetadata = () => resolve(video.duration);
          video.onerror = () => reject(new Error("Nu am putut verifica durata videoclipului TikTok."));
          video.src = tiktokMedia.find(isVideoUrl)!;
        });
        if (duration > tiktokCreator.max_video_post_duration_sec) {
          setError(`Videoclipul depășește limita contului TikTok de ${tiktokCreator.max_video_post_duration_sec} secunde.`);
          return;
        }
      }
    }

    const variants = entries.map(({ platform: p, content, mediaUrls, publishFormat: format }) => {
      const account = accountFor(p)!;
      const override = review ? "" : getVariant(p).scheduledAt;
      // Extragem automat hashtag-urile scrise in text (#exemplu), ca sa fie
      // urmarite corect pe pagina de Analytics - nu trebuie introduse separat.
      const hashtags = story ? [] : Array.from(content.matchAll(/#(\w+)/g)).map((m) => m[1]);
      return {
        accountId: account.id,
        platform: p,
        content,
        mediaUrls,
        hashtags,
        contentTags: editor && JSON.stringify(originalTags) === JSON.stringify(contentTags)
          ? originals.find(v => v.platform === p)?.contentTags ?? contentTags : contentTags,
        publishFormat: format,
        platformSettings: p === "TIKTOK" ? {
          ...tiktokSettings,
          brandOrganicToggle: tiktokSettings.commercialDisclosure && tiktokSettings.brandOrganicToggle,
          brandContentToggle: tiktokSettings.commercialDisclosure && tiktokSettings.brandContentToggle,
        } : undefined,
        // new Date(...) interpretează string-ul "datetime-local" ca oră locală
        // a browser-ului (corect - user-ul a ales ora din perspectiva lui),
        // iar .toISOString() îl convertește la UTC, fără ambiguitate pe server.
        scheduledAt: override ? new Date(override).toISOString() : undefined,
      };
    });

    const missingContent = variants.find(v => !v.content.trim());
    if (!review && missingContent) {
      setError(`Adaugă text pentru ${PLATFORM_META[missingContent.platform].label}.`);
      return;
    }

    let leavingEditor = false;
    setSubmitting(true);
    try {
      if (editor) {
        const response = await fetch(`/api/posts/${editor.id}/edit`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspaceId, mode: editor.mode, expectedUpdatedAt: editor.expectedUpdatedAt,
            title: title.trim(), campaignId: campaign, useSameContent, proposedAt: proposal ?? null, variants, confirmUnschedule }),
        });
        const saved = await response.json();
        if (!response.ok || !saved.id) throw new Error(saved.error || "Modificările nu au fost salvate.");
        router.replace(`/dashboard/posts/${saved.id}`);
        router.refresh();
        leavingEditor = true;
        return;
      }
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          useSameContent,
          campaignId: campaignId ?? undefined,
          // Public campaign summaries may reuse the title. Keep Story notes internal.
          title: story ? "Story" : gallery && !variants[0].content.trim() ? "Carusel" : undefined,
          ...(review
            ? { proposedAt: proposal }
            : { scheduledAt: publishNow ? new Date().toISOString() : scheduledAt ? new Date(scheduledAt).toISOString() : undefined }),
          variants,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Eroare la salvare");
      router.push(data.post?.status === "DRAFT" ? `/dashboard/posts/${data.post.id}` : "/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Eroare la salvare");
    } finally {
      if (!leavingEditor) setSubmitting(false);
    }
  }

  if (availablePlatforms.length === 0) {
    return (
      <div className="rounded-2xl border border-ink-700 bg-ink-800 p-10 text-center">
        <p className="text-mist-300">Nu ai niciun cont conectat încă.</p>
        <a href="/dashboard/accounts" className="text-signal-bright text-sm font-medium hover:underline mt-2 inline-block">
          Conectează un cont →
        </a>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
      <div className="min-w-0 space-y-5">
        {editor && (
          <div className="glass-card grid gap-4 rounded-2xl p-4 sm:grid-cols-2 sm:p-5">
            <label className="min-w-0 text-sm font-medium">
              Titlul postării
              <input value={title} onChange={event => setTitle(event.target.value)} maxLength={200}
                placeholder="Adaugă un titlu" className="input mt-2 w-full" />
            </label>
            <label className="min-w-0 text-sm font-medium">
              Campanie
              <select value={campaign ?? ""} onChange={event => setCampaign(event.target.value || null)}
                className="input mt-2 w-full">
                <option value="">Fără campanie</option>
                {editor.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          </div>
        )}
        {!editor && campaignName && (
          <div className="rounded-xl border border-signal/30 bg-signal-soft px-4 py-2.5 text-sm text-signal-bright">
            Această postare va fi asociată campaniei <strong>{campaignName}</strong>
          </div>
        )}

        {/* Selector platforme */}
        <div className="glass-card rounded-2xl p-5">
          <p className="text-xs text-mist-500 uppercase tracking-wide mb-3">{editor ? "Conturile postării" : "Publică pe"}</p>
          <div className="flex flex-wrap gap-2">
            {availablePlatforms.map((p) => {
              const meta = PLATFORM_META[p];
              const account = accountFor(p);
              const active = selected.has(p);
              return (
                <button
                  key={p}
                  aria-pressed={active}
                  onClick={() => togglePlatform(p)}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition-colors ${
                    active
                      ? "border-signal bg-signal-soft text-mist-100"
                      : "border-ink-600 text-mist-500 hover:border-ink-500"
                  }`}
                >
                  <PlatformIcon platform={p} size={16} />
                  {meta.label}
                  <span className="text-xs text-mist-500">· {account?.accountName ?? "Alege contul"}</span>
                </button>
              );
            })}
          </div>
          {editor && [...selected].map(p => {
            const options = accounts.filter(a => a.platform === p);
            if (!options.length) return <p key={p} role="alert" className="mt-3 text-sm text-state-warning">
              Contul {PLATFORM_META[p].label} a fost deconectat. Reconectează-l sau{" "}
              <button type="button" className="underline" onClick={() => togglePlatform(p)}>elimină destinația</button>.
            </p>;
            if (options.length === 1 && accountFor(p)) return null;
            return <label key={p} className="mt-3 block text-sm font-medium">
              Cont {PLATFORM_META[p].label}
              <select value={accountFor(p)?.id ?? ""} className="input mt-2 w-full"
                onChange={event => {
                  const id = event.target.value;
                  if (p === "TIKTOK") setTikTokConsent(false);
                  setDestinations(prev => ({ ...prev, [p]: id }));
                }}>
                <option value="" disabled>Alege un cont activ</option>
                {options.map(a => <option key={a.id} value={a.id}>{a.accountName}</option>)}
              </select>
            </label>;
          })}
          {hasMeta && (
            <div className="mt-4 border-t border-ink-700 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">Format pentru Facebook și Instagram</span>
                <FormatSelector
                  value={publishFormat}
                  onChange={value => { setError(null); setPublishFormat(value); }}
                  hasVideo={entries.some(v => isMeta(v.platform) && v.mediaUrls.some(isVideoUrl))}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-mist-400">
                {story
                  ? "Adaugă o singură imagine JPEG sau un clip MP4/MOV. Se publică doar fișierul. Textul rămâne o notă internă. Sondajele, întrebările și linkurile interactive se adaugă manual în aplicația rețelei."
                  : publishFormat === "POST"
                    ? "Selectează 2–10 fotografii JPEG pentru un carusel pe Instagram sau o postare cu mai multe fotografii pe Facebook."
                    : "Adaugă câte un clip video pentru fiecare cont."}
              </p>
            </div>
          )}
          {mixedDestinations && (
            <div className="mt-3 rounded-lg bg-signal-soft p-3 text-sm text-mist-100">
              Pentru acest format, păstrează doar conturile Facebook și Instagram selectate.
              <button
                type="button"
                onClick={() => {
                  const meta = activePlatforms.filter(isMeta);
                  setSelected(new Set(meta));
                  setActiveTab(meta[0]);
                  setError(null);
                }}
                className="mt-2 block font-semibold text-signal-bright hover:underline"
              >
                Elimină celelalte platforme
              </button>
            </div>
          )}
        </div>

        {selected.has("TIKTOK") && (
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <div>
              <p className="text-sm font-medium">Setări TikTok Direct Post</p>
              <p className="text-xs text-mist-500 mt-0.5">
                Opțiunile sunt citite direct din contul TikTok conectat și sunt confirmate înainte de publicare.
              </p>
              {tiktokCreator?.creator_nickname && (
                <p className="text-xs text-mist-300 mt-2">Publici ca <strong>{tiktokCreator.creator_nickname}</strong></p>
              )}
            </div>
            {tiktokLoading ? (
              <p className="text-xs text-mist-500">Se încarcă opțiunile creatorului…</p>
            ) : tiktokCreator ? (
              <>
                <label className="block text-xs text-mist-400">
                  Vizibilitate
                  <select
                    value={tiktokSettings.privacyLevel}
                    onChange={(e) => setTikTokSettings((prev) => ({ ...prev, privacyLevel: e.target.value }))}
                    className="mt-1 w-full bg-ink-900 border border-ink-600 rounded-lg px-3 py-2 text-sm text-mist-100"
                  >
                    <option value="" disabled>Alege vizibilitatea…</option>
                    {tiktokCreator.privacy_level_options.map((option) => (
                      <option key={option} value={option}>{option.replaceAll("_", " ")}</option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {([
                    ["allowComment", "Permite comentariile", tiktokCreator.comment_disabled],
                    ["allowDuet", "Permite Duet", tiktokCreator.duet_disabled],
                    ["allowStitch", "Permite Stitch", tiktokCreator.stitch_disabled],
                  ] as const).map(([key, label, forced]) => (
                    <label key={key} className="flex items-center gap-2 text-xs text-mist-300">
                      <input
                        type="checkbox"
                        checked={!forced && tiktokSettings[key]}
                        disabled={forced}
                        onChange={(e) => setTikTokSettings((prev) => ({ ...prev, [key]: e.target.checked }))}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <div className="space-y-2 border-t border-ink-700 pt-3">
                  <label className="flex items-center gap-2 text-xs text-mist-300">
                    <input type="checkbox" checked={tiktokSettings.commercialDisclosure} onChange={(e) => setTikTokSettings((p) => ({ ...p, commercialDisclosure: e.target.checked, brandOrganicToggle: false, brandContentToggle: false }))} />
                    Acest conținut promovează un brand, produs sau serviciu
                  </label>
                  {tiktokSettings.commercialDisclosure && (
                    <div className="pl-5 space-y-2">
                      <label className="flex items-center gap-2 text-xs text-mist-300">
                        <input type="checkbox" checked={tiktokSettings.brandOrganicToggle} onChange={(e) => setTikTokSettings((p) => ({ ...p, brandOrganicToggle: e.target.checked }))} />
                        Brandul tău — va fi etichetat „Promotional content”
                      </label>
                      <label className="flex items-center gap-2 text-xs text-mist-300">
                        <input type="checkbox" disabled={tiktokSettings.privacyLevel === "SELF_ONLY"} checked={tiktokSettings.brandContentToggle} onChange={(e) => setTikTokSettings((p) => ({ ...p, brandContentToggle: e.target.checked }))} />
                        Conținut de brand — va fi etichetat „Paid partnership”
                      </label>
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-xs text-mist-300">
                    <input type="checkbox" checked={tiktokSettings.isAigc} onChange={(e) => setTikTokSettings((p) => ({ ...p, isAigc: e.target.checked }))} />
                    Conținut generat cu AI
                  </label>
                  <label className="flex items-start gap-2 text-xs text-mist-300 border-t border-ink-700 pt-3">
                    <input type="checkbox" checked={tiktokConsent} onChange={(e) => setTikTokConsent(e.target.checked)} />
                    <span>By posting, you agree to TikTok&apos;s Music Usage Confirmation{tiktokSettings.brandContentToggle ? " and Branded Content Policy" : ""}.</span>
                  </label>
                </div>
              </>
            ) : (
              <p className="text-xs text-state-error">Reconectează contul TikTok pentru a încărca opțiunile Direct Post.</p>
            )}
          </div>
        )}

        {/* Toggle continut identic */}
        <div className="glass-card rounded-2xl p-5 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Același conținut pe toate platformele</p>
            <p className="text-xs text-mist-500 mt-0.5">
              Dezactivează dacă vrei text sau imagini diferite per platformă
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={useSameContent}
            aria-label="Același conținut pe toate platformele"
            onClick={toggleShared}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              useSameContent ? "bg-signal" : "bg-ink-600"
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                useSameContent ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Editor */}
        {useSameContent ? (
          <div className="glass-card rounded-2xl p-5 space-y-3">
            <textarea
              ref={sharedTextarea}
              value={sharedContent}
              onChange={(e) => setSharedContent(e.target.value)}
              placeholder={story ? "Notă internă pentru Story (opțional)" : "Ce vrei să comunici?"}
              rows={6}
              className="w-full bg-ink-900 border border-ink-600 rounded-xl p-3 text-sm text-mist-100 placeholder:text-mist-700 focus:border-signal outline-none resize-none"
            />
            {!story && <CharCounts content={sharedContent} platforms={activePlatforms} />}
            <div className="flex flex-wrap items-center gap-2">
              <EmojiPicker onSelect={(emoji) => insertIntoActiveContent(emoji)} />
              <DictationButton key={`${workspaceId}:shared`} textareaRef={sharedTextarea}
                onTextChange={update => setSharedContent(current => update(current))}
                onActiveChange={dictationActivity} disabled={submitting || uploading} />
              <MediaUploader
                mediaUrls={sharedMedia}
                onUpload={(f) => handleUpload(f, "shared")}
                onChange={setSharedMedia}
                meta={hasMeta}
                story={story}
                uploading={uploading}
                disabled={submitting}
              />
            </div>
          </div>
        ) : (
          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="flex flex-wrap border-b border-ink-700">
              {activePlatforms.map((p) => (
                <button
                  key={p}
                  onClick={() => setActiveTab(p)}
                  className={`flex items-center gap-2 px-4 py-3 text-sm border-b-2 transition-colors ${
                    activeTab === p
                      ? "border-signal text-mist-100"
                      : "border-transparent text-mist-500 hover:text-mist-300"
                  }`}
                >
                  <PlatformIcon platform={p} size={15} />
                  {PLATFORM_META[p].label}
                </button>
              ))}
            </div>
            {activeTab && (
              <div className="p-5 space-y-3">
                <textarea
                  ref={platformTextarea}
                  value={getVariant(activeTab).content}
                  onChange={(e) => updateVariant(activeTab, { content: e.target.value })}
                  placeholder={story ? "Notă internă pentru Story (opțional)" : `Text pentru ${PLATFORM_META[activeTab].label}…`}
                  rows={6}
                  className="w-full bg-ink-900 border border-ink-600 rounded-xl p-3 text-sm text-mist-100 placeholder:text-mist-700 focus:border-signal outline-none resize-none"
                />
                {!story && <CharCounts content={getVariant(activeTab).content} platforms={[activeTab]} />}
                <div className="flex flex-wrap items-center gap-2">
                  <EmojiPicker onSelect={(emoji) => insertIntoActiveContent(emoji)} />
                  <DictationButton key={`${workspaceId}:${activeTab}`} textareaRef={platformTextarea}
                    onTextChange={update => setPerPlatform(current => {
                      const variant = current[activeTab] ?? { content: "", mediaUrls: [], scheduledAt: "" };
                      return { ...current, [activeTab]: { ...variant, content: update(variant.content) } };
                    })}
                    onActiveChange={dictationActivity} disabled={submitting || uploading} />
                  <MediaUploader
                    mediaUrls={getVariant(activeTab).mediaUrls}
                    onUpload={(f) => handleUpload(f, activeTab)}
                    onChange={mediaUrls => updateVariant(activeTab, { mediaUrls })}
                    meta={isMeta(activeTab)}
                    story={story}
                    uploading={uploading}
                    disabled={submitting}
                  />
                </div>
                {!review && <label className="block text-xs text-mist-500 pt-1">
                  Oră personalizată pentru {PLATFORM_META[activeTab].label} (opțional)
                  <input
                    type="datetime-local"
                    value={getVariant(activeTab).scheduledAt}
                    onChange={(e) => updateVariant(activeTab, { scheduledAt: e.target.value })}
                    className="mt-1 w-full bg-ink-900 border border-ink-600 rounded-lg px-3 py-2 text-sm text-mist-100 focus:border-signal outline-none"
                  />
                </label>}
              </div>
            )}
          </div>
        )}

        {/* Etichete de conținut (piloni) - pentru breakdown de performanță pe categorie */}
        <div className="glass-card rounded-2xl p-5">
          <p className="text-sm font-medium mb-0.5">Categorie de conținut</p>
          <p className="text-xs text-mist-500 mb-3">
            Opțional — te ajută să vezi mai târziu ce tip de conținut performează cel mai bine
          </p>
          <div className="flex flex-wrap gap-2">
            {CONTENT_TAG_OPTIONS.map((tag) => {
              const active = contentTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setContentTags((prev) =>
                      active ? prev.filter((t) => t !== tag) : [...prev, tag]
                    )
                  }
                  className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                    active
                      ? "border-signal bg-signal-soft text-signal-bright"
                      : "border-ink-600 text-mist-300 hover:border-ink-500"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sugestii: hashtag-uri (din performanța ta reală) + cuvinte cheie (din Search Console) */}
        {!story && (suggestedHashtags.length > 0 || suggestedKeywords.length > 0) && (
          <div className="glass-card rounded-2xl p-5 space-y-4">
            {suggestedHashtags.length > 0 && (
              <div>
                <p className="text-sm font-medium mb-0.5">Hashtag-uri sugerate</p>
                <p className="text-xs text-mist-500 mb-3">
                  Cele care au adus cele mai multe interacțiuni la postările tale anterioare
                </p>
                <div className="flex flex-wrap gap-2">
                  {suggestedHashtags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => insertIntoActiveContent(`#${tag}`)}
                      className="rounded-full border border-ink-600 px-3 py-1.5 text-xs text-signal-bright hover:border-signal hover:bg-signal-soft transition-colors"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {suggestedKeywords.length > 0 && (
              <div>
                <p className="text-sm font-medium mb-0.5">Cuvinte cheie de folosit</p>
                <p className="text-xs text-mist-500 mb-3">
                  Din Google Search Console — cele care aduc deja trafic din căutări
                </p>
                <div className="flex flex-wrap gap-2">
                  {suggestedKeywords.map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => insertIntoActiveContent(kw)}
                      className="rounded-full border border-ink-600 px-3 py-1.5 text-xs text-mist-300 hover:border-signal hover:text-signal-bright transition-colors"
                    >
                      {kw}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Programare */}
        <div className="glass-card rounded-2xl p-5">
          <label htmlFor="compose-schedule" className="block text-sm font-medium mb-3">
            {review ? "Data și ora propuse · România (opțional)" : "Când se publică · ora dispozitivului"}
          </label>
          {bestTimeHint && (
            <button
              type="button"
              onClick={() => {
                const proposed = nextSuggestedTime(bestTimeHint);
                if (review) return setScheduledAt(proposed);
                const localDate = new Date(fromBucharestInput(proposed)!);
                setScheduledAt(new Date(localDate.getTime() - localDate.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
              }}
              className="mb-3 flex items-center gap-2 rounded-lg border border-signal/30 bg-signal-soft px-3 py-2 text-xs text-signal-bright hover:border-signal transition-colors"
            >
              Folosește ora recomandată <strong>{bestTimeHint.label} (România)</strong>
            </button>
          )}
          <input
            id="compose-schedule"
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="w-full bg-ink-900 border border-ink-600 rounded-lg px-3 py-2 text-sm text-mist-100 focus:border-signal outline-none"
          />
          <p className="text-xs text-mist-500 mt-2">
            {review
              ? "Data se aplică tuturor conturilor. Ciorna apare în calendar dacă alegi o dată. Publicarea automată pornește numai după aprobarea din pagina de verificare."
              : "Lasă câmpul gol și apasă „Publică acum” pentru postare imediată."}
          </p>
          {hasIgnoredOverrides && <p className="mt-1 text-xs text-mist-400">Orele individuale setate anterior vor fi ignorate.</p>}
          {editor?.scheduled && (
            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <input type="checkbox" checked={confirmUnschedule} onChange={event => setConfirmUnschedule(event.target.checked)}
                className="mt-0.5 size-5 shrink-0" />
              Confirm că retrag programarea la salvare. Noua versiune rămâne ciornă până la o nouă aprobare.
            </label>
          )}
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-state-error/30 bg-state-error/10 px-4 py-3 text-sm text-state-error">
            {error}
          </div>
        )}

        <div className="flex gap-3">
          {editor && <button type="button" disabled={submitting || uploading} className="px-2 text-sm font-medium text-mist-500"
            onClick={() => { if (confirm("Renunți la modificările nesalvate?")) router.replace(`/dashboard/posts/${editor.id}`); }}>
            Renunță
          </button>}
          <button
            onClick={() => handleSubmit(false)}
            disabled={submitting || uploading || dictating || mixedDestinations || (editor?.scheduled && !confirmUnschedule)}
            className={`flex-1 rounded-xl border px-3 text-sm font-medium py-3 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${editor ? "bg-signal text-white border-signal hover:bg-signal-bright" : "border-ink-600 hover:border-ink-500 text-mist-100"}`}
          >
            {submitting && <ButtonSpinner />}
            {editor?.mode === "copy" ? "Salvează copia ca ciornă" : review ? "Salvează ciorna și verifică" : scheduledAt ? "Programează" : "Salvează ca ciornă"}
          </button>
          {!review && <button
            onClick={() => handleSubmit(true)}
            disabled={submitting || uploading || dictating}
            className="flex-1 rounded-xl bg-signal hover:bg-signal-bright active:scale-[0.98] shadow-floating text-white text-sm font-medium py-3 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {submitting && <ButtonSpinner />}
            Publică acum
          </button>}
        </div>
        {dictating && <p role="status" className="text-xs text-mist-500">Oprește dictarea înainte să salvezi sau să publici textul.</p>}
      </div>

      {/* Preview live */}
      <div className="lg:sticky lg:top-8 space-y-3">
        <p className="text-xs text-mist-500 uppercase tracking-wide">Previzualizare</p>
        {activePlatforms.length === 0 && (
          <p className="text-sm text-mist-500">Alege cel puțin o platformă pentru a vedea previzualizarea.</p>
        )}
        {activePlatforms.map((p) => {
          const account = accountFor(p);
          const content = useSameContent ? sharedContent : getVariant(p).content;
          const mediaUrls = useSameContent ? sharedMedia : getVariant(p).mediaUrls;
          return (
            <div key={p} className="rounded-2xl border border-ink-700 bg-ink-950 p-4">
              <PlatformPreview
                platform={p}
                content={content}
                mediaUrls={mediaUrls}
                accountName={account?.accountName ?? "Alege contul"}
                story={story && isMeta(p)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CharCounts({ content, platforms }: { content: string; platforms: PlatformKey[] }) {
  return (
    <div className="flex flex-wrap gap-3">
      {platforms.map((p) => {
        const limit = PLATFORM_META[p].charLimit ?? 0;
        const over = limit > 0 && content.length > limit;
        return (
          <span key={p} className={`text-xs font-mono ${over ? "text-state-error" : "text-mist-500"}`}>
            {PLATFORM_META[p].short}: {content.length}
            {limit ? `/${limit}` : ""}
          </span>
        );
      })}
    </div>
  );
}

function ButtonSpinner() {
  return (
    <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.4 0 0 5.4 0 12h4Z" />
    </svg>
  );
}
