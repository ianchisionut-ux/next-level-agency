import Link from "@/components/IntentLink";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { CalendarDays, ChartNoAxesCombined, MapPin, Search, ArrowUpRight } from "lucide-react";
import { siteConfig } from "@/lib/data";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata("Signal | Aplicația Next Level Agency", "Signal organizează conținutul și rapoartele fiecărui client, cu integrări autorizate Google Calendar, Business Profile, Analytics 4 și Search Console.", "/signal");

const integrations = [
  { icon: CalendarDays, title: "Google Calendar", text: "Sincronizează evenimentele aplicației într-un calendar creat pentru Signal. Permisiunea este limitată la calendarele create de aplicație." },
  { icon: MapPin, title: "Google Business Profile", text: "Conectează locațiile pe care le administrezi, pregătește postări și vezi indicatorii disponibili: afișări ale profilului, indicații, apeluri și clickuri pe site." },
  { icon: ChartNoAxesCombined, title: "Google Analytics 4", text: "Selectează proprietatea clientului și consultă rapoarte agregate despre trafic, utilizatori, sesiuni și evenimente. Integrarea are acces doar pentru citire." },
  { icon: Search, title: "Google Search Console", text: "Selectează proprietatea web și urmărește clickuri, afișări, poziții și interogări din căutarea Google. Integrarea are acces doar pentru citire." },
];

export default function SignalPage() {
  return (
    <>
      <Header />
      <main id="main-content">
        <section className="nl-band-tint border-b border-[var(--nl-color-border)] px-6 py-16 sm:py-24">
          <div className="mx-auto max-w-5xl">
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--nl-color-link)]">Next Level Agency · Signal</p>
            <h1 className="mt-5 max-w-3xl text-4xl font-extrabold leading-tight tracking-tight text-[var(--nl-color-text)] sm:text-5xl">Conținutul și rapoartele clienților, într-un singur panou.</h1>
            <p className="mt-6 max-w-2xl text-base leading-8 text-[var(--nl-color-text-secondary)]">Signal este aplicația Next Level Agency pentru planificarea postărilor, gestionarea campaniilor și consultarea rezultatelor de marketing. Fiecare client are un spațiu de lucru propriu, cu membrii, conturile și rapoartele sale.</p>
            <div className="mt-7 flex flex-wrap items-center gap-5">
              <Link href="/login" className="nl-button-primary inline-flex items-center gap-2">Intră în Signal <ArrowUpRight size={17} aria-hidden="true" /></Link>
              <a href={"mailto:" + siteConfig.email} className="text-sm font-semibold text-[var(--nl-color-link)] underline underline-offset-4">Asistență și acces</a>
            </div>
          </div>
        </section>

        <section className="bg-[var(--nl-color-surface)] px-6 py-16">
          <div className="mx-auto max-w-5xl">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--nl-color-text)]">Alegi clientul. Conectezi serviciile necesare.</h2>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-[var(--nl-color-text-secondary)]">Din Timeline pregătești și programezi conținutul pentru conturile clientului activ. Din Analiză consulți statisticile și generezi rapoarte. Integrările Google sunt opționale și se activează prin autorizarea contului pe care ai dreptul să îl administrezi.</p>
            <div className="mt-8 grid gap-5 sm:grid-cols-2">
              {integrations.map(({ icon: Icon, title, text }) => <article key={title} className="rounded-2xl border border-[var(--nl-color-border)] bg-[var(--nl-color-surface-subtle)] p-6"><Icon size={25} className="text-[var(--nl-color-link)]" aria-hidden="true" /><h3 className="mt-4 text-lg font-bold text-[var(--nl-color-text)]">{title}</h3><p className="mt-3 text-sm leading-7 text-[var(--nl-color-text-secondary)]">{text}</p></article>)}
            </div>
          </div>
        </section>

        <section className="nl-band-tint border-y border-[var(--nl-color-border)] px-6 py-14">
          <div className="mx-auto grid max-w-5xl gap-8 md:grid-cols-2">
            <div><h2 className="text-2xl font-bold tracking-tight text-[var(--nl-color-text)]">Tu controlezi conexiunile.</h2><p className="mt-4 text-sm leading-7 text-[var(--nl-color-text-secondary)]">Alegi conturile și proprietățile pentru fiecare spațiu. Poți deconecta serviciile din panou și poți revoca accesul din contul Google. Deconectarea oprește sincronizarea viitoare; istoricul deja salvat se gestionează separat.</p></div>
            <div><h2 className="text-2xl font-bold tracking-tight text-[var(--nl-color-text)]">Date folosite pentru funcțiile tale.</h2><p className="mt-4 text-sm leading-7 text-[var(--nl-color-text-secondary)]">Datele Google susțin sincronizarea, publicarea și rapoartele solicitate. Nu sunt vândute, folosite pentru personalizarea reclamelor sau pentru antrenarea modelelor generale de inteligență artificială.</p></div>
          </div>
        </section>

        <section className="bg-[var(--nl-color-surface)] px-6 py-12">
          <div className="mx-auto max-w-5xl text-sm leading-7 text-[var(--nl-color-text-secondary)]">
            <p>Signal este operat de <strong className="text-[var(--nl-color-text)]">{siteConfig.legalName}</strong>, CUI {siteConfig.cui}. Pentru asistență, acces sau solicitări privind datele: <a href={"mailto:" + siteConfig.email} className="text-[var(--nl-color-link)] underline">{siteConfig.email}</a>.</p>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2"><Link href="/politica-de-confidentialitate" className="font-semibold text-[var(--nl-color-link)] underline underline-offset-4">Politica de Confidențialitate</Link><Link href="/termeni-si-conditii" className="font-semibold text-[var(--nl-color-link)] underline underline-offset-4">Termeni și Condiții</Link><Link href="/contact" className="font-semibold text-[var(--nl-color-link)] underline underline-offset-4">Contact</Link></div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
