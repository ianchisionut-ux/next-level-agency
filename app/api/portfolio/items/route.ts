import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { del, put } from "@vercel/blob";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { clients, webProjects } from "@/lib/data";
import { PORTFOLIO_CATALOG_TAG, readPortfolioEditorCatalog } from "@/lib/portfolio-catalog";
import { PROJECT_DESCRIPTION_MAX_LENGTH } from "@/lib/portfolio-description-fields";
import { PROJECT_DESCRIPTIONS_TAG } from "@/lib/portfolio-descriptions";
import {
  PORTFOLIO_IMAGE_MAX_BYTES,
  PORTFOLIO_TITLE_MAX_LENGTH,
  PORTFOLIO_URL_MAX_LENGTH,
} from "@/lib/portfolio-item-fields";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isSuperAdmin } from "@/lib/session";

export const runtime = "nodejs";

const allowedFormats = new Set(["jpeg", "png", "webp"]);

function errorResponse(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

function websiteUrl(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\s\u0000-\u001f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password || url.href.length > PORTFOLIO_URL_MAX_LENGTH ? null : url.href;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  return mutate(request, "create");
}

export async function PATCH(request: Request) {
  return mutate(request, "edit");
}

export async function DELETE(request: Request) {
  return mutate(request, "remove");
}

class Conflict extends Error {}

function refreshPortfolio() {
  try {
    revalidateTag(PORTFOLIO_CATALOG_TAG, { expire: 0 });
    revalidateTag(PROJECT_DESCRIPTIONS_TAG, { expire: 0 });
    revalidatePath("/");
    revalidatePath("/portofoliu");
    revalidatePath("/servicii/[slug]", "page");
    revalidatePath("/dashboard/portofoliu");
  } catch {
    console.error("Could not revalidate the portfolio.");
  }
}

async function mutate(request: Request, mode: "create" | "edit" | "remove") {
  const origin = request.headers.get("origin");
  if (request.headers.get("X-Portfolio-Request") !== "1" || (origin && origin !== new URL(request.url).origin)) {
    return errorResponse("Cerere de încărcare nevalidă.", 403);
  }

  let uploadedUrl: string | undefined;
  try {
    const user = await getCurrentUser();
    if (!user) return errorResponse("Autentifică-te pentru a administra portofoliul.", 401);
    if (!(await isSuperAdmin(user.userId))) return errorResponse("Ai nevoie de acces de administrator.", 403);

    if (Number(request.headers.get("content-length")) > PORTFOLIO_IMAGE_MAX_BYTES + 100_000) {
      return errorResponse("Imaginea poate avea cel mult 4 MB.", 413);
    }

    const form = await request.formData().catch(() => null);
    if (!form) return errorResponse("Formularul nu a putut fi citit.");

    const kind = form.get("kind");
    if (kind !== "project" && kind !== "client") return errorResponse("Alege ce vrei să adaugi.");

    const creating = mode === "create";
    const restoring = mode === "edit" && form.get("restore") === "true";
    const removing = mode === "remove";
    if ((restoring || removing) && kind !== "project") return errorResponse("Doar site-urile pot fi șterse sau restaurate.");
    if (form.has("restore") && !restoring) return errorResponse("Operațiune nevalidă.");
    const id = creating ? `portfolio-${randomUUID()}` : form.get("id");
    const version = creating ? "0" : form.get("revision");
    if (typeof id !== "string" || !id || id.length > 200 || typeof version !== "string" ||
      !/^(0|[1-9]\d{0,9})$/.test(version) || Number(version) >= 2147483647) {
      return errorResponse("Identificator sau versiune nevalidă.");
    }
    const revision = Number(version);
    const catalog = await readPortfolioEditorCatalog();
    const active = kind === "project" ? catalog.projects : catalog.clients.map(c => ({
      id: c.id, title: c.name, url: c.url, thumbnail: c.logo, revision: c.revision,
    }));
    const current = (restoring ? catalog.removedProjects : active).find(entry => entry.id === id);
    if (!creating && !current) return errorResponse("Intrarea nu mai este disponibilă. Reîncarcă pagina.", 404);
    if (current && current.revision !== revision) throw new Conflict();
    const visibilityOnly = removing || restoring;
    const rawTitle = visibilityOnly ? current?.title : form.get("title");
    const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
    if (!title || title.length > PORTFOLIO_TITLE_MAX_LENGTH || /[\u0000-\u001f]/u.test(title)) {
      return errorResponse(`Introdu un nume de cel mult ${PORTFOLIO_TITLE_MAX_LENGTH} de caractere.`);
    }

    const rawUrl = visibilityOnly || !form.has("url") ? current?.url === "#" ? null : current?.url ?? null : form.get("url");
    const link = typeof rawUrl === "string" ? rawUrl.trim() : "";
    const url = link ? websiteUrl(link) : null;
    if ((!url && (link || kind === "project")) || (rawUrl !== null && typeof rawUrl !== "string")) {
      return errorResponse("Introdu o adresă web validă, începând cu https:// sau http://.");
    }

    const rawDescription = kind === "project" && !visibilityOnly ? form.get("description") : null;
    if (rawDescription !== null && (typeof rawDescription !== "string" || rawDescription.includes("\0"))) {
      return errorResponse("Introdu o descriere în format text.");
    }
    const description = rawDescription?.replace(/\r\n?/g, "\n").trim() ?? "";
    if (description.length > PROJECT_DESCRIPTION_MAX_LENGTH) {
      return errorResponse(`Descrierea poate avea cel mult ${PROJECT_DESCRIPTION_MAX_LENGTH} de caractere.`);
    }

    const entries = kind === "project" ? [...active, ...catalog.removedProjects] : active;
    const duplicate = entries.find(item => item.id !== id && (item.title.toLowerCase() === title.toLowerCase() || (url && websiteUrl(item.url) === url)));
    if (duplicate && !removing) {
      return errorResponse(catalog.removedProjects.some(item => item.id === duplicate.id)
        ? "Site-ul există în „Site-uri șterse”. Îl poți restaura de acolo."
        : "Există deja o intrare cu acest nume sau link.", 409);
    }
    const image = visibilityOnly ? null : form.get("image");
    if (creating && !image) return errorResponse("Alege o imagine pentru această intrare.");
    if (image !== null) {
      if (!(image instanceof File) || !image.size) return errorResponse("Alege o imagine validă.");
      if (image.size > PORTFOLIO_IMAGE_MAX_BYTES) return errorResponse("Imaginea poate avea cel mult 4 MB.", 413);
      let optimizedImage: Buffer;
      try {
        const source = sharp(Buffer.from(await image.arrayBuffer()), { limitInputPixels: 24_000_000 });
        const { format } = await source.metadata();
        if (!format || !allowedFormats.has(format)) return errorResponse("Încarcă o imagine JPG, PNG sau WebP.");
        const bounds = kind === "project" ? { width: 1280, height: 1000 } : { width: 640, height: 480 };
        optimizedImage = await source.autoOrient().resize({ ...bounds, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 85 }).toBuffer();
      } catch {
        return errorResponse("Imaginea nu poate fi citită sau are rezoluția prea mare.");
      }
      const uploaded = await put(`portfolio/${kind}/${randomUUID()}.webp`, optimizedImage, {
        access: "public", contentType: "image/webp",
      });
      uploadedUrl = uploaded.url;
    }
    const imageUrl = uploadedUrl ?? current?.thumbnail;
    if (!imageUrl) return errorResponse("Lipsește imaginea.");
    const original = kind === "project" ? webProjects : clients;
    const firstEdit = !creating && revision === 0 && original.some(item => item.id === id);
    const values = { title, url, imageUrl, removedAt: removing ? new Date() : null };
    const nextRevision = creating ? 0 : revision + 1;
    await prisma.$transaction(async tx => {
      if (creating || firstEdit) {
        await tx.portfolioItem.create({ data: { id, kind, ...values, revision: nextRevision } });
      } else {
        const updated = await tx.portfolioItem.updateMany({
          where: { id, kind, revision, removedAt: restoring ? { not: null } : null },
          data: { ...values, revision: { increment: 1 } },
        });
        if (!updated.count) throw new Conflict();
      }
      if (rawDescription !== null) {
        await tx.webProjectDescription.upsert({
          where: { projectId: id }, create: { projectId: id, description }, update: { description },
        });
      }
    });
    refreshPortfolio();
    return NextResponse.json({ id, revision: nextRevision }, { status: creating ? 201 : 200 });
  } catch (error) {
    if (error instanceof Conflict || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      if (uploadedUrl) await del(uploadedUrl).catch(() => console.error("Could not remove a duplicate portfolio upload."));
      return errorResponse(error instanceof Conflict ? "Intrarea a fost modificată între timp. Reîncarcă pagina." : "Numele sau linkul este deja folosit ori intrarea a fost modificată. Reîncarcă pagina.", 409);
    }
    console.error("Could not save an item in the portfolio.");
    return errorResponse("Intrarea nu a putut fi salvată. Încearcă din nou.", 500);
  }
}
