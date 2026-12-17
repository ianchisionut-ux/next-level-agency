"use client";

import Link from "next/link";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { StatusBadge } from "@/app/components/ui/status-badge";
import { PlatformKey } from "@/lib/platform-meta";
import { DeletePostButton } from "@/app/components/posts/delete-post-button";
import { PostPreviewLink, type PostPreviewData } from "@/app/components/posts/post-preview-link";

export type RecentPost = PostPreviewData;

export function RecentPostsList({
  posts,
  accountsCount,
}: {
  posts: RecentPost[];
  accountsCount: number;
}) {
  if (posts.length === 0) {
    return (
      <div className="px-5 py-10 text-center">
        {accountsCount === 0 ? (
          <>
            <p className="text-mist-500 text-sm">
              Ai nevoie de cel puțin un cont conectat înainte să poți programa o postare.
            </p>
            <Link
              href="/dashboard/accounts"
              className="inline-block mt-3 text-signal-bright text-sm font-medium hover:underline"
            >
              Conectează primul cont →
            </Link>
          </>
        ) : (
          <>
            <p className="text-mist-500 text-sm">Nicio postare încă. Prima ta postare durează două minute.</p>
            <Link
              href="/dashboard/compose"
              className="inline-block mt-3 text-signal-bright text-sm font-medium hover:underline"
            >
              Creează prima postare →
            </Link>
          </>
        )}
      </div>
    );
  }

  return (
    <>
      {posts.map((post) => {
        return (
          <div
            key={post.id}
            className="flex items-center justify-between gap-3 px-3 sm:px-4 hover:bg-ink-900/50 transition-colors group"
          >
            <PostPreviewLink post={post} className="min-w-0 flex-1 py-3">
              <p className="text-sm font-medium truncate">
                {post.title || post.variants[0]?.content.slice(0, 60) || "(fără conținut)"}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {post.variants.map((v) => (
                  <PlatformIcon key={v.id} platform={v.platform as PlatformKey} size={13} />
                ))}
                <span className="text-xs text-mist-500 font-mono ml-1">
                  {post.scheduledAt
                    ? new Date(post.scheduledAt).toLocaleDateString("ro-RO", {
                        day: "numeric",
                        month: "short",
                        timeZone: "Europe/Bucharest",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "fără programare"}
                </span>
                <span className="sm:hidden"><StatusBadge status={post.status} /></span>
              </div>
            </PostPreviewLink>

            <div className="hidden sm:flex items-center gap-3 shrink-0">
              <StatusBadge status={post.status} />

              {post.status !== "PUBLISHING" && (
                <DeletePostButton postId={post.id} mode="icon"
                  title={post.title || post.variants[0]?.content.slice(0, 60) || "Postare fără titlu"} />
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
