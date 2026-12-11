import { Mail, Phone } from "lucide-react";
import PublicPageTransition from "@/components/PublicPageTransition";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/IntentLink";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { IconWhatsapp } from "@/components/Icons";
import { siteConfig } from "@/lib/data";

export const metadata = pageMetadata("Contact Next Level | Marketing și web design Zalău", "Discută cu Next Level despre site-ul sau promovarea afacerii tale. Contact prin telefon, WhatsApp și email; agenție din Sălaj, proiecte în România.", "/contact");

export default function ContactPage() {
  const waHref = `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(siteConfig.whatsappMessage)}`;

  return (
    <>
      <Header />
      <PublicPageTransition><main>
        <section className="nl-band-tint py-16 text-center sm:py-24">
          <div className="mx-auto max-w-3xl px-6">
            <p className="eyebrow text-blue-bright">Contact</p>
            <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">
              Hai să discutăm despre afacerea ta
            </h1>
            <p className="mt-5 text-base text-white/60">
              Completează un mesaj, sună-ne sau scrie-ne direct pe WhatsApp —
              răspundem de obicei în câteva ore.
            </p>
          </div>
        </section>

        <section className="py-14 sm:py-20" aria-label="Modalități de contact">
          <div className="mx-auto max-w-6xl px-6">
            <div className="grid gap-5 md:grid-cols-3">
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="nl-section-card min-w-0 p-6 text-center sm:p-8"
              >
                <div aria-hidden="true" className="nl-card-icon mb-4">
                  <IconWhatsapp className="size-6" />
                </div>
                <p className="text-xs font-bold uppercase tracking-widest text-blue">WhatsApp</p>
                <p className="mt-2 text-lg font-extrabold">Scrie-ne acum</p>
                <p className="mt-1 text-sm text-ink-soft">{siteConfig.phone}</p>
                <span className="nl-button-primary mt-5">
                  Deschide WhatsApp
                </span>
              </a>

              <a
                href={`tel:${siteConfig.phone.replace(/\s/g, "")}`}
                className="nl-section-card min-w-0 p-6 text-center sm:p-8"
              >
                <div aria-hidden="true" className="nl-card-icon mb-4">
                  <Phone className="size-5" />
                </div>
                <p className="text-xs font-bold uppercase tracking-widest text-blue">Telefon</p>
                <p className="mt-2 text-lg font-extrabold">Sună-ne direct</p>
                <p className="mt-1 text-sm text-ink-soft">{siteConfig.phone}</p>
                <span className="nl-button-secondary mt-5">
                  Apelează
                </span>
              </a>

              <a
                href={`mailto:${siteConfig.email}`}
                className="nl-section-card min-w-0 p-6 text-center sm:p-8"
              >
                <div aria-hidden="true" className="nl-card-icon mb-4">
                  <Mail className="size-5" />
                </div>
                <p className="text-xs font-bold uppercase tracking-widest text-blue">Email</p>
                <p className="mt-2 text-lg font-extrabold">Trimite un mesaj</p>
                <p className="mt-1 text-sm text-ink-soft wrap-anywhere">{siteConfig.email}</p>
                <span className="nl-button-secondary mt-5">
                  Scrie un email
                </span>
              </a>
            </div>

            {/* Simple contact form (mailto fallback - no backend/admin) */}
            <div className="mt-12 grid gap-5 sm:mt-16 lg:grid-cols-2 lg:gap-8">
              <div className="nl-section-card p-6 sm:p-8">
                <h2 className="text-xl font-extrabold">Trimite-ne un mesaj</h2>
                <p className="mt-2 text-sm text-ink-soft">
                  Formularul deschide clientul tău de email cu mesajul precompletat.
                </p>
                <form
                  action={`mailto:${siteConfig.email}`}
                  method="post"
                  encType="text/plain"
                  className="mt-6 space-y-4"
                >
                  <label className="sr-only" htmlFor="contact-name">Numele tău</label>
                  <input
                    id="contact-name"
                    autoComplete="name"
                    name="Nume"
                    placeholder="Numele tău"
                    required
                    className="w-full rounded-lg border border-line-light bg-white px-4 py-3 text-sm outline-none focus:border-blue"
                  />
                  <label className="sr-only" htmlFor="contact-email">Adresa de email</label>
                  <input
                    id="contact-email"
                    autoComplete="email"
                    name="Email"
                    type="email"
                    placeholder="Adresa de email"
                    required
                    className="w-full rounded-lg border border-line-light bg-white px-4 py-3 text-sm outline-none focus:border-blue"
                  />
                  <label className="sr-only" htmlFor="contact-message">Mesajul tău</label>
                  <textarea
                    id="contact-message"
                    name="Mesaj"
                    placeholder="Spune-ne despre proiectul tău"
                    rows={5}
                    required
                    className="w-full rounded-lg border border-line-light bg-white px-4 py-3 text-sm outline-none focus:border-blue"
                  />
                  <button
                    type="submit"
                    className="nl-button-primary w-full"
                  >
                    TRIMITE MESAJUL
                  </button>
                </form>
              </div>

              <div className="nl-section-card overflow-hidden">
                <iframe
                  title="Locație Next Level Advertising Agency"
                  src={`https://www.google.com/maps?q=${encodeURIComponent(siteConfig.address)}&output=embed`}
                  className="h-full min-h-[380px] w-full"
                  loading="lazy"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="nl-band-dark py-16 text-center sm:py-24" aria-labelledby="audit-contact-title">
          <div className="mx-auto max-w-3xl px-6">
            <p className="eyebrow text-[var(--nl-color-link-on-dark)]">Ai deja un proiect de site în minte?</p>
            <h2 id="audit-contact-title" className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">
              Completează chestionarul de audit
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[var(--nl-color-muted-on-dark)]">
              Un formular ghidat de 3–5 minute prin care ne spui exact ce ai nevoie —
              pagini, stil vizual, buget, termen. Pregătim propunerea mult mai rapid.
            </p>
            <Link href="/chestionar-audit" className="nl-button-primary mt-6">
              Deschide chestionarul
            </Link>
          </div>
        </section>
      </main></PublicPageTransition>
      <Footer />
    </>
  );
}
