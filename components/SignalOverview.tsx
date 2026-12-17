import Link from "@/components/IntentLink";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, Layers3 } from "lucide-react";

export default function SignalOverview() {
  return (
    <section className="nl-band-tint border-y border-[var(--nl-color-border)] py-14 sm:py-16" aria-labelledby="signal-overview-title">
      <div className="nl-section-shell grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-16">
        <div>
          <p className="nl-eyebrow">Aplicația Next Level Agency</p>
          <h2 id="signal-overview-title" className="mt-3 text-3xl font-bold leading-tight tracking-tight text-[var(--nl-color-text)] sm:text-4xl">Signal. Conținut și date,<br />în spațiul fiecărui client.</h2>
          <p className="mt-4 max-w-xl text-sm leading-7 text-[var(--nl-color-text-secondary)]">Pregătești postări, organizezi calendarul și urmărești rapoartele conturilor conectate. Alegi clientul și integrările pe care vrei să le folosești.</p>
          <Link href="/signal" className="nl-text-link mt-5 inline-flex items-center gap-2">Descoperă Signal <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
        <div>
          <ul className="grid gap-3 text-sm text-[var(--nl-color-text)]">
            <li className="flex items-start gap-3"><Layers3 className="mt-0.5 shrink-0 text-[var(--nl-color-link)]" size={19} aria-hidden="true" /><span>Spații separate pentru conturi, campanii și rapoarte.</span></li>
            <li className="flex items-start gap-3"><CalendarDays className="mt-0.5 shrink-0 text-[var(--nl-color-link)]" size={19} aria-hidden="true" /><span>Planificare editorială și un calendar Google creat pentru aplicație.</span></li>
            <li className="flex items-start gap-3"><ChartNoAxesCombined className="mt-0.5 shrink-0 text-[var(--nl-color-link)]" size={19} aria-hidden="true" /><span>Rapoarte din Google Business Profile, GA4 și Search Console, cu autorizarea ta.</span></li>
          </ul>
          <p className="mt-5 border-t border-[var(--nl-color-border)] pt-4 text-xs leading-6 text-[var(--nl-color-text-secondary)]">Află ce date sunt accesate și cum oprești integrările: <Link href="/politica-de-confidentialitate" className="underline underline-offset-2">Confidențialitate</Link> · <Link href="/termeni-si-conditii" className="underline underline-offset-2">Termeni de utilizare</Link>.</p>
        </div>
      </div>
    </section>
  );
}
