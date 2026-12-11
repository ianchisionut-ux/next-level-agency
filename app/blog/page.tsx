import PublicPageTransition from "@/components/PublicPageTransition";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/IntentLink";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { blogGuidance, posts } from "@/lib/blog";
import { serviceContent, type ServiceId } from "@/lib/service-content";
import { BookOpen, ChartNoAxesColumn, Code2, Search, Target, Workflow } from "lucide-react";

export const metadata = pageMetadata("Blog marketing digital, SEO și automatizări | Next Level", "Ghiduri despre campanii Google și Meta, SEO local, web design, branding și automatizări. Idei practice pentru dezvoltarea afacerii tale.", "/blog");

const topicIcons = {
  "branding-identitate": Target,
  "performance-marketing": ChartNoAxesColumn,
  "web-development": Code2,
  "ai-automatizari": Workflow,
  "seo-content-marketing": Search,
} satisfies Record<ServiceId, typeof BookOpen>;

export default function BlogPage() {
  return (
    <>
      <Header />
      <PublicPageTransition><main>
        <section className="nl-band-tint py-16 text-center sm:py-24">
          <div className="mx-auto max-w-3xl px-6">
            <p className="eyebrow text-blue-bright">Blog</p>
            <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">
              Idei despre marketing și creștere
            </h1>
            <p className="mt-5 text-base text-white/60">
              Ghiduri despre alegerea canalelor de promovare, structura unui site,
              conținut și automatizări. Idei de verificat în contextul afacerii tale.
            </p>
          </div>
        </section>

        <section className="bg-paper py-14 text-slate-900 sm:py-20">
          <div className="mx-auto max-w-6xl px-6">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {posts.map((post) => {
                const serviceId = blogGuidance[post.slug]?.serviceId;
                const topic = serviceContent.find(service => service.id === serviceId)?.shortTitle;
                const Icon = serviceId ? topicIcons[serviceId] : BookOpen;
                return (
                  <Link
                    key={post.slug}
                    href={`/blog/${post.slug}`}
                    className="nl-section-card flex flex-col items-start p-6 transition"
                  >
                    <div className="mb-5 flex w-full flex-wrap items-center justify-between gap-3">
                      <span className="nl-card-icon"><Icon size={22} aria-hidden="true" /></span>
                      <time dateTime={post.publishedAt} className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                        {post.date}
                      </time>
                    </div>
                    {topic && <p className="mb-2 text-xs font-semibold text-blue">{topic}</p>}
                    <h2 className="text-lg font-bold leading-snug">{post.title}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-ink-soft">{post.excerpt}</p>
                    <span className="mt-auto pt-5 text-sm font-semibold text-blue">
                      Citește articolul →
                    </span>
                  </Link>
                );
              })}
            </div>
            <div className="nl-band-dark mt-12 rounded-[var(--nl-radius-panel)] p-7 sm:p-10">
              <h2 className="text-xl font-extrabold">De la ghid la implementare</h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-soft">Dacă vrei să discutăm aplicarea ideilor pe site-ul sau promovarea afacerii tale, vezi ce poate include fiecare serviciu și ce clarificăm înainte de ofertă.</p>
              <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold">{serviceContent.map(service => <li key={service.id}><Link href={`/servicii#${service.id}`} className="text-blue hover:underline">{service.title}</Link></li>)}</ul>
            </div>
          </div>
        </section>
      </main></PublicPageTransition>
      <Footer />
    </>
  );
}
