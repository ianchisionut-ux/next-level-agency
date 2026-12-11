import PublicPageTransition from "@/components/PublicPageTransition";
import { pageMetadata } from "@/lib/seo";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { process } from "@/lib/data";
import {
  IconDiscovery,
  IconStrategy,
  IconExecution,
  IconOptimization,
  IconGrowth,
} from "@/components/Icons";

const processIcons = {
  discovery: IconDiscovery,
  strategy: IconStrategy,
  execution: IconExecution,
  optimization: IconOptimization,
  growth: IconGrowth,
};

export const metadata = pageMetadata("Despre Next Level | Agenție de marketing în Sălaj", "Cunoaște Next Level Advertising Agency: strategie, creație și automatizări pentru branduri. Află cum lucrăm cu afacerile din Zalău și România.", "/despre-noi");

export default function DespreNoiPage() {
  return (
    <>
      <Header />
      <PublicPageTransition><main>
        <section className="nl-band-tint py-16 sm:py-24">
          <div className="mx-auto max-w-4xl px-6 text-center">
            <p className="eyebrow text-blue-bright">Despre noi</p>
            <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">
              O echipă obsedată de rezultate
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base text-white/60">
              Next Level Advertising Agency ajută afaceri să crească printr-o
              combinație de branding puternic, marketing performant și
              tehnologie modernă. Stabilim obiectivele și indicatorii de urmărit
              în funcție de proiect, apoi discutăm rezultatele în contextul lor.
            </p>
          </div>
        </section>

        <section className="py-14 sm:py-20">
          <div className="mx-auto grid max-w-6xl items-start gap-5 px-6 lg:grid-cols-2 lg:gap-8">
            <div className="nl-section-card p-6 sm:p-9">
              <div aria-hidden="true" className="nl-card-icon mb-6">
                <IconGrowth className="size-6" />
              </div>
              <p className="eyebrow text-blue">Misiunea noastră</p>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight">
                Creștere reală, măsurabilă, sustenabilă
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-ink-soft">
  Credem că marketingul trebuie să genereze rezultate, nu doar impresii.
  Fiecare proiect începe cu o analiză atentă a afacerii, a pieței și a
  obiectivelor, pentru a construi o strategie adaptată nevoilor reale ale
  fiecărui client.
</p>

<p className="mt-4 text-sm leading-relaxed text-ink-soft">
  Îmbinăm creativitatea cu analiza datelor, brandingul cu performanța și
  conținutul cu publicitatea digitală. Monitorizăm constant fiecare campanie,
  optimizăm fiecare etapă și luăm decizii bazate pe rezultate concrete, nu pe
  presupuneri.
</p>

<p className="mt-4 text-sm leading-relaxed text-ink-soft">
  Obiectivul nostru este să dezvoltăm branduri puternice, să atragem clienți
  relevanți și să construim o creștere sustenabilă, care continuă și după
  încheierea unei campanii.
</p>
            </div>
            <div className="nl-section-card p-6 sm:p-9 lg:mt-10">
              <div aria-hidden="true" className="nl-card-icon mb-6">
                <IconStrategy className="size-6" />
              </div>
              <p className="eyebrow text-blue">Cum lucrăm</p>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight">
                Transparență și comunicare constantă
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-ink-soft">
  Credem că cele mai bune rezultate apar atunci când clientul este implicat și
  informat pe tot parcursul colaborării. De aceea, punem accent pe comunicare
  deschisă, răspunsuri rapide și o relație bazată pe încredere, nu pe promisiuni.
</p>

<p className="mt-4 text-sm leading-relaxed text-ink-soft">
  Ai acces direct la echipa care dezvoltă proiectul tău, primești actualizări
  periodice, rapoarte clare și explicații ușor de înțeles pentru fiecare
  acțiune implementată. Fiecare decizie este susținută de date, analize și
  obiective măsurabile, astfel încât să știi în orice moment unde se află
  proiectul și ce rezultate generează.
</p>

<p className="mt-4 text-sm leading-relaxed text-ink-soft">
  Nu ascundem procese, nu folosim termeni complicați și nu luăm decizii fără
  consultare. Analizăm performanța campaniilor, optimizăm continuu strategiile
  și adaptăm direcția în funcție de evoluția pieței și comportamentul
  publicului.
</p>

<p className="mt-4 text-sm leading-relaxed text-ink-soft">
  Pentru noi, o colaborare de succes înseamnă mai mult decât livrarea unui
  serviciu. Înseamnă un parteneriat pe termen lung, construit pe transparență,
  responsabilitate și obiective comune, în care fiecare investiție este
  orientată către creșterea reală a afacerii.
</p>
            </div>
          </div>
        </section>

        <section className="nl-band-dark py-14 sm:py-20" aria-labelledby="process-title">
          <div className="mx-auto max-w-6xl px-6">
            <h2 id="process-title" className="text-center text-3xl font-extrabold tracking-tight">Etapele colaborării</h2>
            <ol role="list" className="relative mx-auto mt-8 grid max-w-sm list-none gap-2 before:pointer-events-none before:absolute before:inset-x-24 before:top-12 before:hidden before:border-t before:border-dashed before:border-[var(--nl-color-accent-light)]/40 before:content-[''] sm:max-w-none sm:grid-cols-2 sm:gap-4 lg:grid-cols-5 lg:before:block">
              {process.map((p) => {
                const Icon = processIcons[p.icon];
                return (
                  <li key={p.step} className="relative flex items-center gap-5 py-3 lg:block lg:px-3 lg:py-5 lg:text-center">
                    <div className="relative grid size-14 shrink-0 place-items-center rounded-full border border-[var(--nl-color-accent-light)]/40 bg-[var(--nl-color-dark-subtle)] text-[var(--nl-color-link-on-dark)] lg:mx-auto">
                      <span aria-hidden="true"><Icon className="size-6" /></span>
                      <span aria-hidden="true" className="absolute -right-1.5 -bottom-1.5 grid size-6 place-items-center rounded-full bg-[var(--nl-color-brand)] text-[10px] font-bold text-[var(--nl-color-on-dark)]">
                        {p.step}
                      </span>
                    </div>
                    <div className="lg:mt-5">
                      <h3 className="text-sm font-bold uppercase tracking-wide">{p.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-[var(--nl-color-muted-on-dark)]">{p.description}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      </main></PublicPageTransition>
      <Footer />
    </>
  );
}
