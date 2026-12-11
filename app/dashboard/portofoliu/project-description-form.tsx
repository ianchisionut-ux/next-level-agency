"use client";

import { useActionState, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { PROJECT_DESCRIPTION_MAX_LENGTH } from "@/lib/portfolio-description-fields";
import { saveProjectDescription, type SaveProjectDescriptionResult } from "./actions";

type FormState = {
  savedDescription: string;
  result: SaveProjectDescriptionResult | null;
};

export function ProjectDescriptionForm({ projectId, title, initialDescription }: {
  projectId: string;
  title: string;
  initialDescription: string;
}) {
  const [description, setDescription] = useState(initialDescription);
  const [state, submit, pending] = useActionState<FormState, FormData>(async (previous, formData) => {
    try {
      const result = await saveProjectDescription(projectId, formData);
      if (result.status === "saved") {
        setDescription(result.description);
        return { savedDescription: result.description, result };
      }
      return { ...previous, result };
    } catch {
      return {
        ...previous,
        result: { status: "error", message: "Descrierea nu a putut fi salvată. Încearcă din nou." },
      };
    }
  }, { savedDescription: initialDescription, result: null });

  const fieldId = `project-description-${projectId}`;
  const changed = description.trim() !== state.savedDescription;
  const saved = state.result?.status === "saved" && !changed;

  return (
    <form action={submit} aria-labelledby={`${fieldId}-title`} aria-busy={pending} className="glass-card min-w-0 space-y-3 rounded-2xl border border-ink-700 bg-ink-800 p-5">
      <h2 id={`${fieldId}-title`} className="font-display text-lg font-semibold text-mist-100">{title}</h2>
      <label htmlFor={fieldId} className="block text-sm font-medium text-mist-100">Descriere publică</label>
      <textarea
        id={fieldId}
        name="description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Ce ai construit și ce funcții are proiectul?"
        className="input min-h-32 w-full resize-y"
        aria-describedby={`${fieldId}-limit`}
        maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
        readOnly={pending}
        rows={5}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p id={`${fieldId}-limit`} className="text-xs tabular-nums text-mist-500">
          {description.length} / {PROJECT_DESCRIPTION_MAX_LENGTH} caractere
        </p>
        <Button type="submit" loading={pending} disabled={!changed}>Salvează descrierea</Button>
      </div>
      <p role="status" className="min-h-5 text-sm text-state-success">
        {saved && (state.savedDescription ? "Descriere salvată și publicată." : "Descrierea a fost ascunsă.")}
      </p>
      {state.result?.status === "error" && !pending && (
        <p role="alert" className="text-sm text-state-error">{state.result.message}</p>
      )}
    </form>
  );
}
