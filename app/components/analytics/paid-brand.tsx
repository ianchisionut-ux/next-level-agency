import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { names, type Provider } from "@/lib/paid-media/catalog";

export function PaidBrand({ provider }: { provider: Provider }) {
  return <span className="inline-flex items-center gap-2 font-bold text-mist-100">
    <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-ink-700 bg-white">
      {provider === "meta" || provider === "tiktok"
        ? <PlatformIcon platform={provider === "meta" ? "FACEBOOK" : "TIKTOK"} size={20} />
        : <svg width="23" height="23" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeWidth="7" aria-hidden="true">
            {provider === "google" ? <>
              <path d="M4.6 18.5 12 5.5" stroke="#fbbc04" /><path d="m12 5.5 7.4 13" stroke="#4285f4" /><circle cx="4.6" cy="18.5" r="3.5" fill="#34a853" />
            </> : <>
              <path d="M5 18 12 6" stroke="#4285f4" /><path d="m12 18 7-12" stroke="#fbbc04" /><circle cx="5" cy="18" r="3.5" fill="#34a853" />
            </>}
          </svg>}
    </span>
    {names[provider]}
  </span>;
}
