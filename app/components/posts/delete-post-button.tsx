"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useToast } from "@/app/components/ui/toast";

export function DeletePostButton({ postId, title }: { postId: string; title: string }) {
  const router = useRouter();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = deleting || refreshing;

  async function deletePost() {
    if (busy || !confirm(
      `Ștergi „${title}” din NextLevel? Postarea nu se va mai publica automat. Dacă este deja publicată, va rămâne pe rețeaua socială.`,
    )) return;

    setError(null);
    setDeleting(true);
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(postId)}`, { method: "DELETE" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Nu am putut șterge postarea. Încearcă din nou.");
      toast.success("Postarea a fost ștearsă.");
      startTransition(() => router.refresh());
    } catch (error) {
      const message = error instanceof Error ? error.message : "Nu am putut șterge postarea. Încearcă din nou.";
      setError(message);
      toast.error(message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex max-w-xs flex-col items-end gap-1.5">
      <button
        type="button"
        onClick={deletePost}
        disabled={busy}
        aria-label={`Șterge postarea „${title}”`}
        aria-busy={busy}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-state-error/30 px-3 py-2 text-xs font-medium text-state-error transition-colors hover:bg-state-error/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-state-error disabled:cursor-wait disabled:opacity-50"
      >
        <Trash2 size={14} aria-hidden="true" />
        {busy ? "Se șterge…" : "Șterge"}
      </button>
      {error && <p role="alert" className="text-right text-xs text-state-error">{error}</p>}
    </div>
  );
}
