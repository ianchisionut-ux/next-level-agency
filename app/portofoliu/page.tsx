import PublicPageTransition from "@/components/PublicPageTransition";
import { pageMetadata } from "@/lib/seo";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import ClientsSection from "@/components/ClientsSection";
import WebDevelopment from "@/components/WebDevelopment";
import Link from "@/components/IntentLink";
import { getPublicPortfolioCatalog } from "@/lib/portfolio-catalog";
import { getPublicProjectDescriptions } from "@/lib/portfolio-descriptions";
import "./portfolio.css";

export const metadata = pageMetadata("Portofoliu web design și dezvoltare | Next Level", "Vezi site-urile realizate de Next Level și brandurile cu care lucrăm. Explorează proiectele web pentru un site nou, o aplicație sau un redesign.", "/portofoliu");

export default async function PortofoliuPage() {
  const [{ projects, clients }, projectDescriptions] = await Promise.all([
    getPublicPortfolioCatalog(),
    getPublicProjectDescriptions(),
  ]);
  return (
    <>
      <Header />
      <PublicPageTransition><main className="nl-portfolio-page">
        <section className="nl-band-dark py-16 text-center sm:py-24">
          <div className="mx-auto max-w-3xl px-6">
            <p className="eyebrow text-blue-bright">Portofoliu</p>
            <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">
              Site-uri și experiențe digitale
            </h1>
            <p className="mt-5 text-base text-white/60">
              Branduri cu care lucrăm și site-uri pe care le-am construit.
              Explorează proiectele pentru a discuta mai concret despre ce ai nevoie în proiectul tău.
            </p>
          </div>
        </section>

        <ClientsSection clients={clients} />
        <WebDevelopment layout="compact" projects={projects} descriptions={projectDescriptions} />
        <section className="bg-paper px-6 py-14 text-slate-900 sm:py-20">
          <div className="nl-band-dark mx-auto max-w-5xl rounded-[var(--nl-radius-panel)] p-6 sm:p-12">
            <h2 className="text-2xl font-extrabold tracking-tight">De la exemple la proiectul tău</h2>
            <p className="mt-4 leading-relaxed text-ink-soft">Portofoliul web include {new Intl.ListFormat("ro-RO", { type: "conjunction" }).format(projects.map(project => project.title))}. Legăturile din prezentări te ajută să vezi proiectele; cerințele, conținutul și funcțiile potrivite afacerii tale se stabilesc printr-un brief separat.</p>
            <p className="mt-4 leading-relaxed text-ink-soft">Folosește exemplele pentru a ne arăta ce structură sau stil ți se potrivește. În brief clarificăm publicul, obiectivul și ce trebuie să poată face vizitatorul pe site, astfel încât propunerea să răspundă nevoilor afacerii tale.</p>
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Link href="/chestionar-site-prezentare" className="nl-button-primary">Pregătește brief-ul pentru un site de prezentare →</Link>
              <Link href="/servicii#web-development" className="font-semibold text-blue hover:underline">Ce poate include un proiect de web design →</Link>
              <Link href="/contact" className="font-semibold text-blue hover:underline">Discută un proiect de conținut sau promovare →</Link>
            </div>
          </div>
        </section>
      </main></PublicPageTransition>
      <Footer />
    </>
  );
}
