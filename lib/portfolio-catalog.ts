import { unstable_cache } from "next/cache";
import { clients, webProjects, type Client, type WebProject } from "@/lib/data";
import { prisma } from "@/lib/prisma";

export const PORTFOLIO_CATALOG_TAG = "portfolio-catalog";

type PortfolioCatalog = { projects: WebProject[]; clients: Client[] };
const staticCatalog: PortfolioCatalog = { projects: webProjects, clients };

export async function readPortfolioCatalog(): Promise<PortfolioCatalog> {
  const items = await prisma.portfolioItem.findMany({
    select: { id: true, kind: true, title: true, url: true, imageUrl: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const projects = [...webProjects];
  const brands = [...clients];

  for (const item of items) {
    if (item.kind === "project" && item.url) {
      projects.push({ id: item.id, title: item.title, url: item.url, thumbnail: item.imageUrl });
    } else if (item.kind === "client") {
      brands.push({ name: item.title, url: item.url ?? "", logo: item.imageUrl });
    }
  }

  return { projects, clients: brands };
}

const readCachedPortfolioCatalog = unstable_cache(
  readPortfolioCatalog,
  [PORTFOLIO_CATALOG_TAG],
  { tags: [PORTFOLIO_CATALOG_TAG], revalidate: 300 },
);

export async function getPublicPortfolioCatalog(): Promise<PortfolioCatalog> {
  if (!process.env.DATABASE_URL) return staticCatalog;
  try {
    return await readCachedPortfolioCatalog();
  } catch {
    console.error("Could not load the portfolio catalog.");
    return staticCatalog;
  }
}
