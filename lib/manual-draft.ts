export type ManualDraft = {
  platform: "LINKEDIN";
  content: string;
  mediaUrls: string[];
};

export function parseManualDraft(value: unknown): ManualDraft | null {
  if (!value || typeof value !== "object") return null;
  const { platform, content, mediaUrls } = value as Partial<ManualDraft>;
  if (platform !== "LINKEDIN" || typeof content !== "string" ||
      !Array.isArray(mediaUrls) ||
      !mediaUrls.every(url => typeof url === "string" && url.startsWith("https://"))) {
    return null;
  }
  return { platform, content, mediaUrls };
}
