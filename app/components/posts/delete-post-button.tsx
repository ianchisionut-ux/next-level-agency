"use client";

import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useToast } from "@/app/components/ui/toast";

// Controls visibility only. The DELETE handler rechecks membership and locks the post.
const CanDeletePost = createContext(false);

export function PostPermissions({ canDelete, children }: { canDelete: boolean; children: ReactNode }) {
  return <CanDeletePost.Provider value={canDelete}>{children}</CanDeletePost.Provider>;
}

export function DeletePostButton({ postId, title, mode = "compact", onDeletedAction }: {
  postId: string;
  title: string;
  mode?: "compact" | "card" | "icon";
  onDeletedAction?: () => void;
}) {
  const canDelete = useContext(CanDeletePost);
  const router = useRouter();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = deleting || refreshing;
  if (!canDelete) return null;

  async function deletePost() {
    if (busy || !confirm(
      `Ștergi „${title}” din NextLevel? Se elimină toate variantele postării și se anulează programarea pe toate platformele. Ce s-a publicat deja rămâne pe rețelele sociale.`,
    )) return;

    setError(null);
    setDeleting(true);
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(postId)}`, { method: "DELETE" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Nu am putut șterge postarea. Încearcă din nou.");
      toast.success("Postarea a fost ștearsă.");
      startTransition(() => router.refresh());
      onDeletedAction?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Nu am putut șterge postarea. Încearcă din nou.";
      setError(message);
      toast.error(message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className={mode === "card" ? "w-full" : "flex max-w-xs flex-col items-end gap-1.5"}>
      <button
        type="button"
        onClick={deletePost}
        disabled={busy}
        aria-label={`Șterge postarea „${title}”`}
        aria-busy={busy}
        className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors hover:bg-state-error/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-state-error disabled:cursor-wait disabled:opacity-50 ${
          mode === "icon" ? "p-1.5 text-mist-500 hover:text-state-error pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
            : `border border-state-error/30 px-3 text-state-error ${mode === "card" ? "w-full py-1.5 max-lg:min-h-11 pointer-coarse:min-h-11" : "py-2"}`
        }`}
      >
        {mode !== "card" && <Trash2 size={15} aria-hidden="true" />}
        {mode !== "icon" && (busy ? "Se șterge…" : mode === "card" ? "Șterge postarea" : "Șterge")}
      </button>
      {error && <p role="alert" className="text-right text-xs text-state-error">{error}</p>}
    </div>
  );
}
