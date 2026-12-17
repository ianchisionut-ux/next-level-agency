import { unstable_cache } from "next/cache";
import { clients, webProjects, type Client, type WebProject } from "@/lib/data";
import { prisma } from "@/lib/prisma";

export const PORTFOLIO_CATALOG_TAG = "portfolio-catalog";

type PortfolioCatalog = { projects: WebProject[]; clients: Client[] };
const staticCatalog: PortfolioCatalog = { projects: webProjects, clients };

// Built-in items keep their original order and ID. On their first edit the
// dashboard writes a row with that ID, including a tombstone if removed.
export async function readPortfolioEditorCatalog() {
  const items = await prisma.portfolioItem.findMany({
    select: { id: true, kind: true, title: true, url: true, imageUrl: true, revision: true, removedAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const projects = new Map<string, WebProject & { revision: number }>(
    webProjects.map(p => [p.id, { ...p, revision: 0 }]),
  );
  const removedProjects = [];
  const brands = new Map(clients.map(c => [c.id, { ...c, revision: 0 }]));
  for (const item of items) {
    const { id, title, imageUrl, revision } = item;
    if (item.kind === "project" && item.url) {
      const project = { ...projects.get(id), id, title, url: item.url, thumbnail: imageUrl, revision };
      if (item.removedAt) {
        projects.delete(id);
        removedProjects.push(project);
      } else {
        projects.set(id, project);
      }
    } else if (item.kind === "client") {
      brands.set(id, { id, name: title, url: item.url ?? "", logo: imageUrl, revision });
    }
  }

  return { projects: [...projects.values()], removedProjects, clients: [...brands.values()] };
}

export async function readPortfolioCatalog(): Promise<PortfolioCatalog> {
  const { projects, clients } = await readPortfolioEditorCatalog();
  return { projects, clients };
}

const readCachedPortfolioCatalog = unstable_cache(
  readPortfolioCatalog,
  [PORTFOLIO_CATALOG_TAG, "editable-v1"],
  { tags: [PORTFOLIO_CATALOG_TAG], revalidate: 300 },
);

export async function getPublicPortfolioCatalog(): Promise<PortfolioCatalog> {
  if (!process.env.DATABASE_URL) return staticCatalog;
  try {
    return await readCachedPortfolioCatalog();
  } catch {
    console.error("Could not load the portfolio catalog.");
    // A DB outage must not republish a removed project or an obsolete logo.
    return { projects: [], clients: [] };
  }
}
