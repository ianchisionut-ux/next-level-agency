// Only an image preview is loaded here. Videos play on the review page.
export function DraftThumbnail({ url, large = false }: { url?: string; large?: boolean }) {
  if (!url || !url.startsWith("https://")) return null;
  const size = large ? "my-1.5 h-20 w-full" : "h-14 w-11 shrink-0";

  if (/\.(mp4|mov|webm|m4v)(?:[?#]|$)/i.test(url)) {
    return (
      <span className={`${size} flex flex-col items-center justify-center rounded-md bg-signal-soft text-[11px] font-semibold text-signal-bright`}>
        <span aria-hidden="true">▶</span>
        Reel
      </span>
    );
  }
  if (!/\.(jpe?g|png|webp)(?:[?#]|$)/i.test(url)) return null;

  return (
    <img
      src={url}
      alt=""
      draggable={false}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={`${size} rounded-md bg-ink-800 object-contain`}
    />
  );
}
