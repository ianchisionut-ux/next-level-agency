import { redirect } from "next/navigation";
import { PageHeader } from "@/app/components/ui/page-header";
import { webProjects } from "@/lib/data";
import { readProjectDescriptions } from "@/lib/portfolio-descriptions";
import { getCurrentUser, isSuperAdmin } from "@/lib/session";
import { ProjectDescriptionForm } from "./project-description-form";

export default async function PortfolioEditorPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isSuperAdmin(user.userId))) redirect("/dashboard");

  let descriptions: Record<string, string> | null = null;
  try {
    descriptions = await readProjectDescriptions();
  } catch {
    console.error("Could not load web project descriptions in the dashboard.");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portofoliu site"
        description="Scrie ce ai realizat pentru fiecare proiect. Descrierea salvată apare sub card, pe site. Lasă câmpul gol și salvează pentru a ascunde textul."
        actions={(
          <a
            href="/portofoliu#work-title"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-ink-700 px-4 py-2 text-sm text-mist-100 hover:border-signal hover:text-signal-bright"
          >
            Vezi portofoliul public ↗
          </a>
        )}
      />

      {descriptions ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {webProjects.map(({ id, title }) => (
            <ProjectDescriptionForm
              key={id}
              projectId={id}
              title={title}
              initialDescription={descriptions[id] ?? ""}
            />
          ))}
        </div>
      ) : (
        <p role="alert" className="glass-card rounded-2xl border border-ink-700 bg-ink-800 p-5 text-sm text-state-error">
          Descrierile nu au putut fi încărcate. Reîncarcă pagina pentru a încerca din nou.
        </p>
      )}
    </div>
  );
}
