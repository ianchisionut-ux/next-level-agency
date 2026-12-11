import PublicPageTransition from "@/components/PublicPageTransition";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/IntentLink";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import {
  IconTarget,
  IconChart,
  IconCode,
  IconBot,
  IconSearch,
} from "@/components/Icons";
import { siteConfig } from "@/lib/data";
import { serviceContent, serviceQuestions } from "@/lib/service-content";
import { serviceDetailPaths, serviceHref } from "@/lib/service-links";
import { posts } from "@/lib/blog";

export const metadata = pageMetadata("Servicii de marketing digital, web design și SEO | Next Level", "Branding, campanii Google și Meta, web design, SEO și automatizări. Află cui se adresează, ce poate include un proiect și cum începem colaborarea.", "/servicii");

const serviceIcons = {
  target: IconTarget,
  chart: IconChart,
  code: IconCode,
  bot: IconBot,
  search: IconSearch,
};

export default function ServiciiPage() {
  return (
    <>
      <Header />
      <PublicPageTransition><main>
        <section className="nl-band-tint py-16 text-center sm:py-24">
          <div className="mx-auto max-w-3xl px-6">
            <p className="eyebrow text-blue-bright">Serviciile noastre</p>
            <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">
              Marketing digital, web design și automatizări
            </h1>
            <p className="mt-5 text-base text-white/60">
              Alegem serviciile în funcție de nevoia afacerii, nu un pachet identic pentru toată lumea.
              Aici poți vedea ce poate include fiecare direcție și ce clarificăm înainte de ofertă.
            </p>
            <p className="mt-4 text-sm text-white/60">Sediul nostru este în Mirșid, Sălaj. Colaborăm cu afaceri din Zalău și cu proiecte din România, inclusiv online.</p>
            <nav aria-label="Categorii de servicii" className="mt-8 flex flex-wrap justify-center gap-3">
              {serviceContent.map(service => <a key={service.id} href={`#${service.id}`} className="nl-button-secondary">{service.shortTitle}</a>)}
            </nav>
          </div>
        </section>

        <section className="py-14 sm:py-20">
          <div className="mx-auto max-w-6xl px-6">
            <div className="space-y-8">
              {serviceContent.map((service) => {
                const Icon = serviceIcons[service.icon];
                return (
                  <article
                    key={service.title}
                    id={service.id}
                    aria-labelledby={`${service.id}-title`}
                    className="nl-section-card scroll-mt-28 overflow-hidden"
                  >
                    <div className="relative isolate overflow-hidden border-b border-line-light bg-linear-to-br from-[var(--nl-color-surface-subtle)] to-[var(--nl-color-surface-tint)] p-6 sm:px-9 sm:py-8">
                      <div aria-hidden="true" className="pointer-events-none absolute -top-20 -right-14 -z-10 hidden size-60 rotate-12 place-items-center rounded-[3rem] border border-blue/10 text-blue/10 sm:grid">
                        <Icon className="size-36 stroke-[0.55]" />
                      </div>
                      <div className="flex items-center gap-4">
                        <div aria-hidden="true" className="nl-card-icon shrink-0">
                          <Icon className="size-6" />
                        </div>
                        <h2 id={`${service.id}-title`} className="text-xl font-extrabold tracking-tight sm:text-2xl">{service.title}</h2>
                      </div>
                      <p className="mt-4 max-w-3xl leading-relaxed text-ink-soft">
                        {service.introduction}
                      </p>
                    </div>
                    <div className="p-6 sm:p-9">
                      <div className="max-w-4xl"><h3 className="font-bold">Ce nevoie poate rezolva</h3><p className="mt-2 text-sm leading-relaxed text-ink-soft">{service.problem}</p></div>
                      <div className="mt-7 grid gap-8 md:grid-cols-2">
                        <div>
                          <h3 className="font-bold">Cui se adresează</h3>
                          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{service.suitableFor}</p>
                          <h3 className="mt-6 font-bold">Cum abordăm proiectul</h3>
                          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{service.approach}</p>
                          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">{service.steps.map(step => <li key={step}>{step}</li>)}</ol>
                        </div>
                        <div>
                          <h3 className="font-bold">Ce poate include</h3>
                          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">{service.deliverables.map(deliverable => <li key={deliverable}>{deliverable}</li>)}</ul>
                          <p className="mt-4 text-sm leading-relaxed text-ink-soft">Livrabilele exacte sunt cele agreate în oferta proiectului.</p>
                        </div>
                      </div>
                      <div className="mt-7 rounded-xl border border-line-light bg-paper-soft p-5"><h3 className="font-bold">Ce clarificăm înainte de ofertă</h3><ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">{service.beforeQuote.map(question => <li key={question}>{question}</li>)}</ul></div>
                      <p className="mt-5 border-l-2 border-blue/40 pl-4 text-sm leading-relaxed text-ink-soft">{service.expectation}</p>
                      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
                        {service.id in serviceDetailPaths && <Link href={serviceHref(service.id)} className="nl-button-primary">Explorează serviciul vizual →</Link>}
                        <Link href={service.id === "web-development" ? "/chestionar-site-prezentare" : "/contact"} className="font-semibold text-blue hover:underline">{service.id === "web-development" ? "Descrie site-ul de care ai nevoie" : `Discută despre ${service.shortTitle.toLocaleLowerCase("ro-RO")}`} →</Link>
                        <Link href="/portofoliu" className="text-sm font-semibold text-blue hover:underline">Vezi proiectele din portofoliu →</Link>
                      </div>
                      <div className="mt-6 border-t border-line-light pt-5">
                        <h3 className="text-sm font-bold">Ghiduri pentru decizia ta</h3>
                        <ul className="mt-2 space-y-2 text-sm">{service.relatedSlugs.map(slug => posts.find(post => post.slug === slug)).filter((post): post is (typeof posts)[number] => Boolean(post)).map(post => <li key={post.slug}><Link href={`/blog/${post.slug}`} className="text-blue hover:underline">{post.title}</Link></li>)}</ul>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="nl-band-tint py-16" aria-labelledby="service-questions-title">
          <div className="mx-auto max-w-4xl px-6">
            <h2 id="service-questions-title" className="text-3xl font-extrabold tracking-tight">Întrebări înainte de colaborare</h2>
            <div className="mt-7 space-y-3">{serviceQuestions.map(item => <details key={item.question} className="nl-section-card p-5"><summary className="cursor-pointer font-bold">{item.question}</summary><p className="mt-3 text-sm leading-relaxed text-ink-soft">{item.answer}</p></details>)}</div>
          </div>
        </section>

        <section className="nl-band-dark py-16 text-center sm:py-24">
          <div className="mx-auto max-w-2xl px-6">
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Nu știi de unde să începi?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[var(--nl-color-muted-on-dark)]">
              Spune-ne ce vrei să îmbunătățești, ce ai deja și care sunt limitele proiectului. Alegem împreună ce merită făcut mai întâi.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <a
                href={`https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(siteConfig.whatsappMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="nl-button-primary"
              >
                PROGRAMEAZĂ O DISCUȚIE
              </a>
              <Link
                href="/contact"
                className="nl-button-secondary"
              >
                VEZI CONTACT
              </Link>
            </div>
          </div>
        </section>
      </main></PublicPageTransition>
      <Footer />
    </>
  );
}
