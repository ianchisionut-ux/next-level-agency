import { redirect } from "next/navigation";
import { PageHeader } from "@/app/components/ui/page-header";
import { readPortfolioEditorCatalog } from "@/lib/portfolio-catalog";
import { readProjectDescriptions } from "@/lib/portfolio-descriptions";
import { getCurrentUser, isSuperAdmin } from "@/lib/session";
import { PortfolioItemForm } from "./portfolio-item-form";
import { PortfolioEntry } from "./project-description-form";

type EditorCatalog = Awaited<ReturnType<typeof readPortfolioEditorCatalog>>;

export default async function PortfolioEditorPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isSuperAdmin(user.userId))) redirect("/dashboard");

  let portfolio: { catalog: EditorCatalog; descriptions: Record<string, string> } | undefined;
  try {
    const [catalog, descriptions] = await Promise.all([readPortfolioEditorCatalog(), readProjectDescriptions()]);
    portfolio = { catalog, descriptions };
  } catch {
    console.error("Could not load the portfolio editor.");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portofoliu site"
        description="Gestionează proiectele și logo-urile afișate pe site-ul Next Level."
        actions={(
          <>
            {portfolio && <>
              <a href="#portfolio-edit-projects" className="py-2 text-sm text-signal hover:underline">Site-uri</a>
              <a href="#portfolio-published-clients" className="py-2 text-sm text-signal hover:underline">Logo-uri</a>
              <a href="#portfolio-add" className="rounded-lg bg-signal px-4 py-2 text-sm font-medium text-white hover:bg-signal-bright">+ Adaugă</a>
            </>}
            <a href="/portofoliu" target="_blank" rel="noopener noreferrer"
              className="rounded-lg border border-ink-600 px-4 py-2 text-sm text-mist-100 hover:border-signal hover:text-signal-bright">
              Vezi portofoliul public ↗
            </a>
          </>
        )}
      />

      {portfolio ? <PortfolioEditor {...portfolio} /> : (
        <p role="alert" className="glass-card rounded-2xl border border-ink-700 bg-ink-800 p-5 text-sm text-state-error">
          Portofoliul nu a putut fi încărcat. Reîncarcă pagina pentru a încerca din nou.
        </p>
      )}
    </div>
  );
}

function PortfolioEditor({ catalog, descriptions }: { catalog: EditorCatalog; descriptions: Record<string, string> }) {
  function projects(items: EditorCatalog["projects"], removed = false) {
    return (
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {items.map(({ id, title, thumbnail, url, revision }) => (
          <PortfolioEntry key={id} item={{
            kind: "project", id, revision, title, image: thumbnail, url, removed, description: descriptions[id] ?? "",
          }} />
        ))}
      </div>
    );
  }

  return (
    <>
      <section aria-labelledby="portfolio-edit-projects" className="space-y-4">
        <h2 id="portfolio-edit-projects" className="scroll-mt-24 font-display text-lg font-semibold">Site-uri publicate ({catalog.projects.length})</h2>
        {catalog.projects.length ? projects(catalog.projects) : (
          <p className="text-sm text-mist-500">Nu ai site-uri publicate. <a href="#portfolio-add" className="text-signal underline">Adaugă un proiect</a></p>
        )}
        {catalog.removedProjects.length > 0 && (
          <details className="rounded-xl border border-ink-700 bg-ink-800">
            <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold">Site-uri șterse ({catalog.removedProjects.length})</summary>
            <div className="border-t border-ink-700 bg-ink-900 p-3">{projects(catalog.removedProjects, true)}</div>
          </details>
        )}
      </section>

      <section aria-labelledby="portfolio-published-clients" className="space-y-4">
        <h2 id="portfolio-published-clients" className="scroll-mt-24 font-display text-lg font-semibold">Logo-uri publicate ({catalog.clients.length})</h2>
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {catalog.clients.map(({ id, name, logo, url, revision }) => (
            <PortfolioEntry key={id} item={{ kind: "client", id, revision, title: name, image: logo, url: url === "#" ? "" : url }} />
          ))}
        </div>
      </section>

      <section id="portfolio-add" aria-label="Adaugă în portofoliu" className="grid scroll-mt-24 items-start gap-4 xl:grid-cols-2">
        <PortfolioItemForm kind="project" />
        <PortfolioItemForm kind="client" />
      </section>
    </>
  );
}
