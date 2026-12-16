"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/app/components/ui/modal";
import { PostDetail, type PostDetailProps } from "@/app/components/posts/post-detail";

export function PostDetailModal({ postId, onClose }: { postId: string | null; onClose: () => void }) {
  const [detail, setDetail] = useState<PostDetailProps | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!postId) {
      setDetail(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setDetail(null);
    setError(null);

    fetch(`/api/posts/${postId}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data.error) throw new Error(data.error);
        setDetail({ post: data.post, canEdit: data.canEdit === true, canApprove: data.canApprove === true });
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Eroare la încărcare");
      });

    return () => {
      cancelled = true;
    };
  }, [postId]);

  return (
    <Modal open={postId !== null} onClose={onClose} maxWidth="max-w-4xl">
      {error && (
        <p className="rounded-xl border border-state-error/30 bg-state-error/10 px-4 py-3 text-sm text-state-error">
          {error}
        </p>
      )}
      {!error && !detail && (
        <div className="flex items-center justify-center py-16">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-signal border-t-transparent" />
        </div>
      )}
      {detail && detail.post.id === postId && <PostDetail key={postId} {...detail} />}
    </Modal>
  );
}
