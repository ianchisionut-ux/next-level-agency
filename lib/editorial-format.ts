type Format = { platform: string; publishFormat?: string; mediaUrls: string[] };

// Composer has one destination per platform and one format selector for Meta.
// Never silently merge two accounts or turn a Story into a feed post on save.
export function canRepresentInComposer(variants: Pick<Format, "platform" | "publishFormat">[]) {
  const meta = variants.filter(v => v.platform === "FACEBOOK" || v.platform === "INSTAGRAM");
  return new Set(variants.map(v => v.platform)).size === variants.length &&
    new Set(meta.map(v => v.publishFormat ?? "POST")).size <= 1;
}

export function requiresReview(campaignId: string | null | undefined, variants: Format[]) {
  return Boolean(campaignId) || variants.some(v =>
    (v.platform === "FACEBOOK" || v.platform === "INSTAGRAM") &&
    (v.publishFormat === "STORY" || v.mediaUrls.length > 1));
}

export function reviewFormatError(v: Format & { content: string }): string | null {
  const format = v.publishFormat ?? "POST";
  const meta = v.platform === "FACEBOOK" || v.platform === "INSTAGRAM";
  const files: string[] = [];
  const jpeg = (path: string) => /\.jpe?g$/i.test(path);
  const video = (path: string) => /\.(mp4|mov)$/i.test(path);
  if (!["POST", "REEL", "STORY"].includes(format)) return "Format de publicare necunoscut.";
  for (const raw of v.mediaUrls) {
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || url.username || url.password) return "Fișierele trebuie să aibă adrese HTTPS publice.";
      files.push(url.pathname);
    } catch {
      return "Verifică adresa fișierului.";
    }
  }
  if (format === "STORY") {
    if (!meta || files.length !== 1 || !(jpeg(files[0]) || video(files[0]))) {
      return "Pentru Story, alege o singură imagine JPEG sau un clip MP4/MOV pe Facebook sau Instagram.";
    }
    return null;
  }
  if (files.length > 1 && (!meta || format !== "POST" || files.length > 10 || !files.every(jpeg))) {
    return "Pentru un carusel, alege între 2 și 10 imagini JPEG în ordinea publicării, pe Facebook sau Instagram.";
  }
  if (meta && format === "REEL" && (files.length !== 1 || !video(files[0]))) {
    return "Un Reel necesită un clip MP4 sau MOV.";
  }
  if (v.platform === "INSTAGRAM") {
    if (!files.length) return "Instagram necesită un fișier media.";
    if ([...v.content].length > 2200) return "Scurtează descrierea Instagram la cel mult 2.200 de caractere.";
  }
  return !files.length && !v.content.trim() ? "Adaugă text sau un fișier media." : null;
}
