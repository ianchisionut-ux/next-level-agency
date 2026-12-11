"use server";

import { revalidatePath, updateTag } from "next/cache";
import { webProjects } from "@/lib/data";
import { PROJECT_DESCRIPTION_MAX_LENGTH } from "@/lib/portfolio-description-fields";
import { PROJECT_DESCRIPTIONS_TAG } from "@/lib/portfolio-descriptions";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isSuperAdmin } from "@/lib/session";

export type SaveProjectDescriptionResult =
  | { status: "saved"; description: string }
  | { status: "error"; message: string };

export async function saveProjectDescription(
  projectId: string,
  formData: FormData,
): Promise<SaveProjectDescriptionResult> {
  const user = await getCurrentUser();
  if (!user || !(await isSuperAdmin(user.userId))) {
    return { status: "error", message: "Ai nevoie de acces de administrator pentru a edita portofoliul." };
  }

  const value = formData.get("description");
  if (typeof value !== "string" || value.includes("\0")) {
    return { status: "error", message: "Introdu o descriere în format text." };
  }

  const description = value.replace(/\r\n?/g, "\n").trim();
  if (description.length > PROJECT_DESCRIPTION_MAX_LENGTH) {
    return { status: "error", message: `Descrierea poate avea cel mult ${PROJECT_DESCRIPTION_MAX_LENGTH} de caractere.` };
  }

  try {
    const projectExists = webProjects.some(project => project.id === projectId) ||
      await prisma.portfolioItem.findUnique({ where: { id: projectId, kind: "project" }, select: { id: true } });
    if (!projectExists) {
      return { status: "error", message: "Proiectul nu mai este disponibil în portofoliu." };
    }

    await prisma.webProjectDescription.upsert({
      where: { projectId },
      create: { projectId, description },
      update: { description },
    });
  } catch {
    console.error("Could not save the web project description.");
    return { status: "error", message: "Descrierea nu a putut fi salvată. Încearcă din nou." };
  }

  updateTag(PROJECT_DESCRIPTIONS_TAG);
  revalidatePath("/");
  revalidatePath("/portofoliu");
  return { status: "saved", description };
}
