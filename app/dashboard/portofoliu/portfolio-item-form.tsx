"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/app/components/ui/button";
import { PROJECT_DESCRIPTION_MAX_LENGTH } from "@/lib/portfolio-description-fields";
import { PORTFOLIO_IMAGE_MAX_BYTES, PORTFOLIO_TITLE_MAX_LENGTH, PORTFOLIO_URL_MAX_LENGTH } from "@/lib/portfolio-item-fields";

export function PortfolioItemForm({ kind }: { kind: "project" | "client" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const isProject = kind === "project";
  const prefix = `portfolio-add-${kind}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const form = event.currentTarget;
    const data = new FormData(form);
    const image = data.get("image");
    if (!(image instanceof File) || !image.size || image.size > PORTFOLIO_IMAGE_MAX_BYTES) {
      setMessage({ type: "error", text: "Alege o imagine de maximum 4 MB." });
      return;
    }

    data.set("kind", kind);
    const url = String(data.get("url") ?? "").trim();
    if (url && !/^[a-z][a-z\d+.-]*:\/\//i.test(url)) data.set("url", `https://${url}`);
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch("/api/portfolio/items", {
        method: "POST",
        headers: { "X-Portfolio-Request": "1" },
        body: data,
      });
      const result = await response.json().catch(() => null) as { id?: string; error?: string } | null;
      if (!response.ok || !result?.id) {
        const fallback = response.status === 413
          ? "Imaginea este prea mare. Alege una de maximum 4 MB."
          : "Nu am putut publica. Încearcă din nou.";
        setMessage({ type: "error", text: result?.error ?? fallback });
        return;
      }

      form.reset();
      setMessage({ type: "success", text: isProject ? "Site-ul a fost adăugat în portofoliu." : "Logo-ul clientului a fost adăugat." });
      router.refresh();
    } catch {
      setMessage({ type: "error", text: "Conexiunea a fost întreruptă. Încearcă din nou." });
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      aria-labelledby={`${prefix}-heading`}
      aria-busy={pending}
      className="glass-card min-w-0 rounded-2xl border border-ink-700 bg-ink-800 p-5"
    >
      <h2 id={`${prefix}-heading`} className="font-display text-lg font-semibold text-mist-100">
        {isProject ? "Adaugă un site" : "Adaugă un logo de client"}
      </h2>
      <fieldset disabled={pending} className="mt-4 min-w-0 space-y-4">
        <div>
          <label htmlFor={`${prefix}-title`} className="mb-1.5 block text-sm font-medium">{isProject ? "Numele proiectului" : "Numele clientului"}</label>
          <input id={`${prefix}-title`} name="title" className="input w-full" type="text" maxLength={PORTFOLIO_TITLE_MAX_LENGTH} required />
        </div>
        <div>
          <label htmlFor={`${prefix}-url`} className="mb-1.5 block text-sm font-medium">
            {isProject ? "Adresa site-ului" : "Adresa site-ului clientului (opțional)"}
          </label>
          <input
            id={`${prefix}-url`}
            name="url"
            className="input w-full"
            type="text"
            inputMode="url"
            placeholder="https://exemplu.ro"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={PORTFOLIO_URL_MAX_LENGTH}
            required={isProject}
          />
        </div>
        <div>
          <label htmlFor={`${prefix}-image`} className="mb-1.5 block text-sm font-medium">{isProject ? "Captură de ecran" : "Imaginea logo-ului"}</label>
          <input
            id={`${prefix}-image`}
            name="image"
            className="input w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-signal/10 file:px-3 file:py-1 file:text-sm file:font-semibold file:text-signal-bright"
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            aria-describedby={`${prefix}-image-hint`}
            required
          />
          <p id={`${prefix}-image-hint`} className="mt-1.5 text-xs text-mist-500">
            JPG, PNG sau WebP, maximum 4 MB.{isProject && " Pentru card, folosește o captură orizontală."}
          </p>
        </div>
        {isProject && (
          <div>
            <label htmlFor={`${prefix}-description`} className="mb-1.5 block text-sm font-medium">Descriere publică (opțional)</label>
            <textarea id={`${prefix}-description`} name="description" className="input w-full resize-y" rows={3} maxLength={PROJECT_DESCRIPTION_MAX_LENGTH} />
          </div>
        )}
        <Button type="submit" loading={pending}>{isProject ? "Publică site-ul" : "Publică logo-ul"}</Button>
      </fieldset>
      <p role="status" className="mt-3 min-h-5 text-sm text-state-success">
        {message?.type === "success" && message.text}
      </p>
      {message?.type === "error" && <p role="alert" className="mt-1 text-sm text-state-error">{message.text}</p>}
    </form>
  );
}
