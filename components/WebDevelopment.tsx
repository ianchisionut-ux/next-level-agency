import { webProjects, type WebProject } from "@/lib/data";
import Image from "next/image";
import { ChevronDown } from "lucide-react";
import ProjectPreview from "@/components/ProjectPreview";
import styles from "./web-development.module.css";

const TEASER_LENGTH = 150;
const romanianSentences = new Intl.Segmenter("ro", { granularity: "sentence" });

function ProjectDescription({ description, title }: { description: string; title: string }) {
  const firstLine = description.split(/\r?\n/, 1)[0];
  const firstSentence = romanianSentences.segment(firstLine)[Symbol.iterator]().next().value?.segment.trimEnd() ?? firstLine;
  const prefix = Array.from(firstSentence).slice(0, TEASER_LENGTH).join("");
  const truncated = prefix.length < firstSentence.length;
  const teaser = truncated && !/^\s/u.test(firstSentence.slice(prefix.length))
    ? prefix.replace(/\s+\S*$/u, "")
    : prefix.trimEnd();
  const continuation = description.slice(teaser.length).trimStart();

  return (
    <div className={styles.description}>
      <p className={styles.teaser}>{teaser}{truncated && "…"}</p>
      {continuation && (
        <details className={styles.details}>
          <summary>
            <span>Detalii despre proiect<span className="sr-only">: {title}</span></span>
            <ChevronDown size={18} aria-hidden="true" className={styles.chevron} />
          </summary>
          <p>{continuation}</p>
        </details>
      )}
    </div>
  );
}

export default function WebDevelopment({ layout = "showcase", projects = webProjects, descriptions = {} }: {
  layout?: "showcase" | "compact";
  projects?: readonly WebProject[];
  descriptions?: Record<string, string>;
} = {}) {
  const compact = layout === "compact";
  const featuredPair = !compact && projects.length % 3 === 2;
  return (
    <section className={`nl-work-showcase ${compact ? "nl-band-tint" : "bg-paper"} py-20 text-slate-900`} aria-labelledby="work-title">
      <div className="mx-auto max-w-7xl px-6">
        <div className="nl-work-heading mb-12">
          <p className="nl-eyebrow">Proiecte digitale. Experiențe reale.</p>
          <h2 id="work-title" className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Site-uri pe care le-am construit
          </h2>
          <p className="mt-3 max-w-xl text-base text-ink-soft">
            O parte din proiectele web dezvoltate pentru clienții noștri.
          </p>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-light bg-paper-soft p-10 text-center text-sm text-ink-soft">
            Selecția de proiecte web este în curs de actualizare.
          </div>
        ) : (
          <div className={`nl-work-grid ${featuredPair ? "" : "nl-work-grid--uniform"} grid grid-cols-1 gap-6 sm:grid-cols-2 ${compact ? "" : "lg:grid-cols-3"}`}>
            {projects.map((project, index) => {
              const description = descriptions[project.id]?.trim();
              return (
                <ProjectPreview
                  key={project.id}
                  url={project.url}
                  title={project.title}
                  thumbnail={<Image
                    src={project.thumbnail}
                    alt={`Site-ul ${project.title}`}
                    fill
                    unoptimized={!project.thumbnail.startsWith("/")}
                    sizes={`(min-width: 1024px) ${compact ? 520 : featuredPair && index < 2 ? 640 : 400}px, (min-width: 640px) 50vw, 100vw`}
                    className={`h-full w-full object-cover motion-safe:transition motion-safe:duration-300 ${project.previewCrop ? "scale-[1.35] object-center motion-safe:group-hover:scale-[1.39]" : "object-top motion-safe:group-hover:scale-105"}`}
                  />}
                  details={description ? <ProjectDescription description={description} title={project.title} /> : undefined}
                >
                  <a href={project.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 p-5">
                    <h3 className="font-bold text-slate-900">{project.title}</h3>
                    <span className="text-sm font-semibold text-blue">Vezi site-ul →</span>
                  </a>
                </ProjectPreview>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
