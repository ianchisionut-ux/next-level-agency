import { unstable_cache } from "next/cache";
import { webProjects } from "@/lib/data";
import { prisma } from "@/lib/prisma";

export const PROJECT_DESCRIPTIONS_TAG = "web-project-descriptions";

export async function readProjectDescriptions(): Promise<Record<string, string>> {
  const rows = await prisma.webProjectDescription.findMany({
    where: { projectId: { in: webProjects.map(project => project.id) } },
    select: { projectId: true, description: true },
  });
  return Object.fromEntries(rows.map(row => [row.projectId, row.description]));
}

const readCachedDescriptions = unstable_cache(
  readProjectDescriptions,
  [PROJECT_DESCRIPTIONS_TAG],
  { tags: [PROJECT_DESCRIPTIONS_TAG], revalidate: 300 },
);

export async function getPublicProjectDescriptions(): Promise<Record<string, string>> {
  if (!process.env.DATABASE_URL) return {};

  try {
    return await readCachedDescriptions();
  } catch {
    console.error("Could not load web project descriptions.");
    return {};
  }
}
