import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { del, put } from "@vercel/blob";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { clients, webProjects } from "@/lib/data";
import { PORTFOLIO_CATALOG_TAG } from "@/lib/portfolio-catalog";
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
  if (request.headers.get("X-Portfolio-Request") !== "1") {
    return errorResponse("Cerere de încărcare nevalidă.", 403);
  }

  let uploadedUrl: string | undefined;
  try {
    const user = await getCurrentUser();
    if (!user) return errorResponse("Autentifică-te pentru a adăuga în portofoliu.", 401);
    if (!(await isSuperAdmin(user.userId))) return errorResponse("Ai nevoie de acces de administrator.", 403);

    if (Number(request.headers.get("content-length")) > PORTFOLIO_IMAGE_MAX_BYTES + 100_000) {
      return errorResponse("Imaginea poate avea cel mult 4 MB.", 413);
    }

    const form = await request.formData().catch(() => null);
    if (!form) return errorResponse("Formularul nu a putut fi citit.");

    const kind = form.get("kind");
    if (kind !== "project" && kind !== "client") return errorResponse("Alege ce vrei să adaugi.");

    const rawTitle = form.get("title");
    const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
    if (!title || title.length > PORTFOLIO_TITLE_MAX_LENGTH || /[\u0000-\u001f]/u.test(title)) {
      return errorResponse(`Introdu un nume de cel mult ${PORTFOLIO_TITLE_MAX_LENGTH} de caractere.`);
    }

    const rawUrl = form.get("url");
    const link = typeof rawUrl === "string" ? rawUrl.trim() : "";
    const url = link ? websiteUrl(link) : null;
    if ((!url && (link || kind === "project")) || (rawUrl !== null && typeof rawUrl !== "string")) {
      return errorResponse("Introdu o adresă web validă, începând cu https:// sau http://.");
    }

    const rawDescription = kind === "project" ? form.get("description") : null;
    if (rawDescription !== null && (typeof rawDescription !== "string" || rawDescription.includes("\0"))) {
      return errorResponse("Introdu o descriere în format text.");
    }
    const description = rawDescription?.replace(/\r\n?/g, "\n").trim() ?? "";
    if (description.length > PROJECT_DESCRIPTION_MAX_LENGTH) {
      return errorResponse(`Descrierea poate avea cel mult ${PROJECT_DESCRIPTION_MAX_LENGTH} de caractere.`);
    }

    const image = form.get("image");
    if (!(image instanceof File) || !image.size) return errorResponse("Alege o imagine pentru această intrare.");
    if (image.size > PORTFOLIO_IMAGE_MAX_BYTES) return errorResponse("Imaginea poate avea cel mult 4 MB.", 413);

    const existing = kind === "project" ? webProjects : clients.map(client => ({ title: client.name, url: client.url }));
    const duplicate = existing.some(item => item.title.toLowerCase() === title.toLowerCase() || (url && websiteUrl(item.url) === url));
    if (duplicate || await prisma.portfolioItem.findFirst({
      where: { kind, OR: [{ title: { equals: title, mode: "insensitive" } }, ...(url ? [{ url }] : [])] },
      select: { id: true },
    })) {
      return errorResponse("Există deja o intrare cu acest nume sau link.", 409);
    }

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

    const id = `portfolio-${randomUUID()}`;
    const uploaded = await put(`portfolio/${kind}/${id}.webp`, optimizedImage, {
      access: "public",
      contentType: "image/webp",
    });
    uploadedUrl = uploaded.url;

    const createItem = prisma.portfolioItem.create({ data: { id, kind, title, url, imageUrl: uploaded.url } });
    if (description) {
      const createDescription = prisma.webProjectDescription.create({ data: { projectId: id, description } });
      await prisma.$transaction([createItem, createDescription]);
    } else {
      await createItem;
    }

    try {
      revalidateTag(PORTFOLIO_CATALOG_TAG, { expire: 0 });
      if (description) revalidateTag(PROJECT_DESCRIPTIONS_TAG, { expire: 0 });
      revalidatePath("/");
      revalidatePath("/portofoliu");
    } catch {
      console.error("Could not revalidate the portfolio after creating an item.");
    }

    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      if (uploadedUrl) await del(uploadedUrl).catch(() => console.error("Could not remove a duplicate portfolio upload."));
      return errorResponse("Există deja o intrare cu acest nume sau link.", 409);
    }
    console.error("Could not add an item to the portfolio.");
    return errorResponse("Intrarea nu a putut fi salvată. Încearcă din nou.", 500);
  }
}
