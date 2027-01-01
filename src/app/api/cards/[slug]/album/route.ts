// =============================================================================
// /api/cards/[slug]/album
//
// GET  — public list of APPROVED photos (paginated). Visitor flow.
// POST — the owner adds a photo, stored APPROVED.
//
// All photos persist via the same storage adapter the rest of the app uses
// (local disk in dev, Vercel Blob in prod).
// =============================================================================

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canPublishCardPreview } from "@/lib/card-share-visibility";
import { putAsset, STORAGE_LIMITS } from "@/lib/storage";
import { resolveAssetUrl } from "@/lib/cardAssetUrl";
import {
  AlbumUploadSchema,
} from "@/lib/validation";
import { requireCardEditAccess, EditTokenError } from "@/lib/auth/edit-token";
import { getOptionalUser } from "@/lib/auth/require-user";
import { uploadRefusal } from "@/lib/cards/owner-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REFUSED = {
  409: "Diese Karte ist geschlossen.",
  413: `Datei zu groß (max ${STORAGE_LIMITS.maxBytesHuman}).`,
  429: "Zu viele Fotos. Bitte später noch einmal.",
};

// -----------------------------------------------------------------------------
// Pagination defaults — keep visitor-facing pages small to bound payload size
// and enable infinite-scroll on the public album view.
// -----------------------------------------------------------------------------
const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 48;

// -----------------------------------------------------------------------------
// GET — public list of APPROVED photos for this card.
//
// Query params:
//   page     — 1-indexed page number (default 1)
//   pageSize — 1..MAX_PAGE_SIZE (default DEFAULT_PAGE_SIZE)
//
// Response: { photos, total, hasMore }
// 404 if the slug doesn't resolve to a PUBLISHED card so we never leak the
// existence of pending/cancelled orders.
// -----------------------------------------------------------------------------
export async function GET(
  req: NextRequest,
  { params }: { params: { slug: string } },
) {
  const slug = params.slug;
  const url = new URL(req.url);

  const pageRaw = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const pageSizeRaw = Number.parseInt(
    url.searchParams.get("pageSize") ?? String(DEFAULT_PAGE_SIZE),
    10,
  );
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const pageSize = Math.min(
    Math.max(Number.isFinite(pageSizeRaw) ? pageSizeRaw : DEFAULT_PAGE_SIZE, 1),
    MAX_PAGE_SIZE,
  );

  const order = await prisma.cardOrder.findUnique({
    where: { slug },
    select: { id: true, slug: true, status: true, visibility: true, cardData: true },
  });
  if (!order || !canPublishCardPreview(order)) {
    return NextResponse.json({ error: "Karte nicht gefunden." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const where = { cardOrderId: order.id, status: "APPROVED" } as const;

  const [total, rows] = await prisma.$transaction([
    prisma.cardAlbumPhoto.count({ where }),
    prisma.cardAlbumPhoto.findMany({
      where,
      orderBy: [{ approvedAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        // Pull just the visitor side's contactName so the public album can
        // surface "📎 Asya Konak ile" badges without leaking the full
        // CardConnection record.
        connection: {
          include: {
            visitorCard: { select: { contactName: true, slug: true, status: true, visibility: true, cardData: true } },
          },
        },
      },
    }),
  ]);

  const photos = rows.map((row) => ({
    id: row.id,
    photoPath: resolveAssetUrl(row.photoPath),
    caption: row.caption,
    uploaderName: row.uploaderName,
    connectionId: row.connectionId,
    connectionName: canPublishCardPreview(row.connection?.visitorCard ?? null) ? row.connection?.visitorCard.contactName ?? null : null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
  }));

  return NextResponse.json({
    photos,
    total,
    hasMore: page * pageSize < total,
  });
}

// -----------------------------------------------------------------------------
// POST — the owner adds a photo: signed in, or with `?t=<editToken>`. Checked before the body is read.
//
// Body: multipart/form-data
//   photo   — File (required, JPEG/PNG/WEBP, ≤ 5 MB)
//   caption — optional string ≤ 500
// -----------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: { slug: string } },
) {
  const order = await prisma.cardOrder.findUnique({
    where: { slug: params.slug },
    select: { id: true, slug: true, status: true, visibility: true, cardData: true },
  });
  if (!order || !canPublishCardPreview(order)) {
    return NextResponse.json({ error: "Karte nicht gefunden." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  try {
    await requireCardEditAccess(req, order.id, await getOptionalUser(req));
  } catch (err) {
    if (err instanceof EditTokenError) {
      return NextResponse.json({ error: err.code }, { status: err.status });
    }
    throw err;
  }
  const refused = uploadRefusal(req, order, STORAGE_LIMITS.maxBytes);
  if (refused) return NextResponse.json({ error: REFUSED[refused] }, { status: refused });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }

  const file = form.get("photo");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Foto fehlt." }, { status: 400 });
  }
  // JPEG/PNG/WEBP only — SVG is excluded here even though the storage adapter
  // accepts it elsewhere, because SVG is an attack vector for XSS via inline
  // <script> when rendered with a permissive Content-Type. Albums only need
  // raster formats.
  const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!allowed.has(file.type)) {
    return NextResponse.json(
      { error: "Nur JPEG, PNG oder WEBP erlaubt." },
      { status: 400 },
    );
  }
  if (file.size > STORAGE_LIMITS.maxBytes) {
    return NextResponse.json(
      { error: `Datei zu groß (max ${STORAGE_LIMITS.maxBytesHuman}).` },
      { status: 413 },
    );
  }

  const parsed = AlbumUploadSchema.safeParse({
    caption: form.get("caption") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Eingabe ungültig." },
      { status: 400 },
    );
  }

  const ext =
    file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";

  let storedUrl: string;
  try {
    const body = Buffer.from(await file.arrayBuffer());
    const result = await putAsset({
      kind: "album",
      ext,
      body,
      contentType: file.type,
    });
    storedUrl = result.url;
  } catch (err) {
    console.error("[album] storage error:", err);
    return NextResponse.json({ error: "Upload fehlgeschlagen." }, { status: 500 });
  }

  const created = await prisma.cardAlbumPhoto.create({
    data: {
      cardOrderId: order.id,
      uploaderType: "owner",
      photoPath: storedUrl,
      caption: parsed.data.caption,
      status: "APPROVED",
      approvedAt: new Date(),
    },
    select: { id: true, status: true },
  });

  return NextResponse.json(created, { status: 201 });
}
