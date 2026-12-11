import { redirect } from "next/navigation";
import { PageHeader } from "@/app/components/ui/page-header";
import { readPortfolioCatalog } from "@/lib/portfolio-catalog";
import { readProjectDescriptions } from "@/lib/portfolio-descriptions";
import { getCurrentUser, isSuperAdmin } from "@/lib/session";
import { PortfolioItemForm } from "./portfolio-item-form";
import { ProjectDescriptionForm } from "./project-description-form";

export default async function PortfolioEditorPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isSuperAdmin(user.userId))) redirect("/dashboard");

  let portfolio: {
    catalog: Awaited<ReturnType<typeof readPortfolioCatalog>>;
    descriptions: Record<string, string>;
  } | undefined;
  try {
    const [catalog, descriptions] = await Promise.all([readPortfolioCatalog(), readProjectDescriptions()]);
    portfolio = { catalog, descriptions };
  } catch {
    console.error("Could not load web project descriptions in the dashboard.");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portofoliu site"
        description="Adaugă site-uri și logo-uri de clienți sau editează descrierile proiectelor publicate."
        actions={(
          <>
            {portfolio && <a href="#portfolio-edit-projects" className="px-4 py-2 text-sm text-mist-100 hover:text-signal-bright">Editează descrierile</a>}
            <a
              href="/portofoliu"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-ink-700 px-4 py-2 text-sm text-mist-100 hover:border-signal hover:text-signal-bright"
            >
              Vezi portofoliul public ↗
            </a>
          </>
        )}
      />

      {portfolio ? (
        <PortfolioEditor catalog={portfolio.catalog} descriptions={portfolio.descriptions} />
      ) : (
        <p role="alert" className="glass-card rounded-2xl border border-ink-700 bg-ink-800 p-5 text-sm text-state-error">
          Portofoliul nu a putut fi încărcat. Reîncarcă pagina pentru a încerca din nou.
        </p>
      )}
    </div>
  );
}

function PortfolioEditor({ catalog, descriptions }: {
  catalog: Awaited<ReturnType<typeof readPortfolioCatalog>>;
  descriptions: Record<string, string>;
}) {
  return (
    <>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <PortfolioItemForm kind="project" />
        <PortfolioItemForm kind="client" />
      </div>

      <section aria-labelledby="portfolio-edit-projects" className="space-y-4">
        <div>
          <h2 id="portfolio-edit-projects" className="scroll-mt-20 font-display text-lg font-semibold">Descrieri proiecte</h2>
          <p className="mt-1 text-sm text-mist-500">Descrierea salvată apare sub card. Golește câmpul și salvează pentru a o ascunde.</p>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {catalog.projects.map(({ id, title }) => (
            <ProjectDescriptionForm key={id} projectId={id} title={title} initialDescription={descriptions[id] ?? ""} />
          ))}
        </div>
      </section>

      <section aria-labelledby="portfolio-published-clients" className="glass-card rounded-2xl border border-ink-700 bg-ink-800 p-5">
        <h2 id="portfolio-published-clients" className="font-display text-lg font-semibold">Logo-uri publicate ({catalog.clients.length})</h2>
        <ul className="mt-3 grid gap-2 text-sm text-mist-500 sm:grid-cols-2 xl:grid-cols-3">
          {catalog.clients.map(({ name, logo }) => <li key={`${name}:${logo}`}>{name}</li>)}
        </ul>
      </section>
    </>
  );
}
