import Link from "@/components/IntentLink";
import Image from "next/image";
import { IconFacebook, IconInstagram, IconTiktok } from "./Icons";
import { siteConfig } from "@/lib/data";
import { serviceContent } from "@/lib/service-content";
import { serviceHref } from "@/lib/service-links";
import CookieSettingsLink from "./CookieSettingsLink";

export default function Footer() {
  return (
    <footer className="public-marketing-footer nl-band-dark">
      <div className="mx-auto max-w-7xl px-6 py-14">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Image src="/brand/logo-full-dark.png" alt="Next Level Advertising Agency" width={1412} height={478} sizes="107px" className="h-9 w-auto object-contain" loading="lazy" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/50">
              Branding, campanii de marketing digital, web design, SEO și
              automatizări pentru afaceri.
            </p>
            <div className="mt-5 flex items-center gap-4">
              <a
                href={siteConfig.socials.facebook}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="text-white/50 transition hover:text-white"
              >
                <IconFacebook />
              </a>
              <a
                href={siteConfig.socials.instagram}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="text-white/50 transition hover:text-white"
              >
                <IconInstagram />
              </a>
              {siteConfig.socials.tiktok ? (
                <a
                  href={siteConfig.socials.tiktok}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TikTok"
                  className="text-white/50 transition hover:text-white"
                >
                  <IconTiktok />
                </a>
              ) : (
                <span title="În curând" className="cursor-default text-white/20">
                  <IconTiktok />
                </span>
              )}
            </div>

            <div className="mt-7">
              <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-white/40">
                Partener tehnologic
              </p>
              <div className="inline-flex rounded-2xl bg-white p-1.5 shadow-[0_10px_35px_rgba(0,0,0,0.25)] ring-1 ring-white/15">
                <Image
                  src="/brand/meta-tech-provider.png"
                  alt="Next Level este Meta Tech Provider"
                  width={1024}
                  height={400}
                  sizes="224px"
                  loading="lazy"
                  className="h-auto w-56 rounded-xl"
                />
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-widest text-white/40">Servicii</h2>
            <ul className="mt-4 space-y-2 text-sm text-white/60">
              {serviceContent.map(service => <li key={service.id}><Link href={serviceHref(service.id)} className="hover:text-white">{service.title}</Link></li>)}
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-widest text-white/40">Companie</h2>
            <ul className="mt-4 space-y-2 text-sm text-white/60">
              <li><Link href="/despre-noi" className="hover:text-white">Despre noi</Link></li>
              <li><Link href="/portofoliu" className="hover:text-white">Portofoliu</Link></li>
              <li><Link href="/blog" className="hover:text-white">Blog</Link></li>
              <li><Link href="/signal" className="hover:text-white">Aplicația Signal</Link></li>
              <li><Link href="/chestionar-audit" className="hover:text-white">Ofertă</Link></li>
              <li><Link href="/contact" className="hover:text-white">Contact</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-widest text-white/40">Contact</h2>
            <ul className="mt-4 space-y-2 text-sm text-white/60">
              <li>{siteConfig.address}</li>
              <li>
                <a href={`mailto:${siteConfig.email}`} className="hover:text-white">{siteConfig.email}</a>
              </li>
              <li>
                <a href={`tel:${siteConfig.phone.replace(/\s/g, "")}`} className="hover:text-white">{siteConfig.phone}</a>
              </li>
            </ul>
            <Link
              href="/contact"
              className="nl-button-secondary mt-4"
            >
              PROGRAMEAZĂ O DISCUȚIE
            </Link>
          </div>
        </div>

        {/* Sigle obligatorii conform legislației (OUG 34/2014, Reg. UE 524/2013):
            SAL - Soluționarea Alternativă a Litigiilor (ANPC)
            SOL - Soluționarea Online a Litigiilor (Comisia Europeană) */}
        <div className="mt-12 flex flex-wrap items-center justify-center gap-6 border-t border-white/10 pt-8">
          <a
            href="https://anpc.ro/ce-este-sal/"
            target="_blank"
            rel="nofollow noopener noreferrer"
            className="rounded-lg bg-white p-2 transition hover:opacity-90"
          >
            <Image
              src="/legal/anpc-sal.png"
              alt="Soluționarea Alternativă a Litigiilor"
              width={500}
              height={124}
              sizes="(min-width: 640px) 194px, 162px"
              loading="lazy"
              className="h-10 w-auto sm:h-12"
            />
          </a>
          <a
            href="https://ec.europa.eu/consumers/odr"
            target="_blank"
            rel="nofollow noopener noreferrer"
            className="rounded-lg bg-white p-2 transition hover:opacity-90"
          >
            <Image
              src="/legal/anpc-sol.png"
              alt="Soluționarea Online a Litigiilor"
              width={500}
              height={124}
              sizes="(min-width: 640px) 194px, 162px"
              loading="lazy"
              className="h-10 w-auto sm:h-12"
            />
          </a>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-white/40 sm:flex-row">
          <div className="text-center sm:text-left">
            <p>
              Copyright © {new Date().getFullYear()} {siteConfig.legalName}. Toate drepturile rezervate.
            </p>
            <p className="mt-1 text-white/50">
              CUI {siteConfig.cui} · {siteConfig.tradeRegistryNumber}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-5">
            <Link href="/termeni-si-conditii" className="hover:text-white/70">Termeni și Condiții</Link>
            <Link href="/politica-de-confidentialitate" className="hover:text-white/70">Politica de Confidențialitate</Link>
            <Link href="/politica-de-cookies" className="hover:text-white/70">Politica de Cookies</Link>
            <CookieSettingsLink className="hover:text-white/70">Setări Cookies</CookieSettingsLink>
            <Link href="/declaratie-de-accesibilitate" className="hover:text-white/70">Declarație de Accesibilitate</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
