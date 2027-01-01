// =============================================================================
// POST /api/uploads?order=<id>[&t=<editToken>]
//
// Pictures and clips for a card that already exists, sent by its owner: signed in, or through the card's edit link.
// Accepts multipart/form-data with `file` and `kind` fields and persists the asset via the storage adapter
// (filesystem in dev, Vercel Blob in prod).
//
// Limits and types are centralized in src/lib/storage.ts so they stay in sync
// with the QR-art generation pipeline (which writes via the same adapter).
// =============================================================================

import { NextRequest, NextResponse } from "next/server";
import { putAsset, STORAGE_LIMITS } from "@/lib/storage";
import { readVideoDurationSeconds } from "@/lib/video-duration";
import { getOptionalUser } from "@/lib/auth/require-user";
import { EditTokenError, requireCardEditAccess } from "@/lib/auth/edit-token";
import { uploadRefusal } from "@/lib/cards/owner-upload";

export const runtime = "nodejs";

const ALLOWED_KINDS = new Set(["photo", "logo", "gallery", "video"]);
const REFUSED = {
  409: "This card is closed.",
  413: `File too large (max ${STORAGE_LIMITS.maxVideoBytesHuman})`,
  429: "Too many uploads — please try again later.",
};

export async function POST(req: NextRequest) {
  // Who is asking and how large the request is are settled before a single byte of it is read.
  let refused: ReturnType<typeof uploadRefusal>;
  try {
    const wanted = new URL(req.url).searchParams.get("order") ?? "";
    const card = await requireCardEditAccess(req, wanted, await getOptionalUser(req));
    refused = uploadRefusal(req, card, STORAGE_LIMITS.maxVideoBytes);
  } catch (err) {
    if (err instanceof EditTokenError) {
      return NextResponse.json({ error: err.code }, { status: err.status });
    }
    throw err;
  }
  if (refused) return NextResponse.json({ error: REFUSED[refused] }, { status: refused });

  const form = await req.formData();
  const file = form.get("file");
  const kind = String(form.get("kind") ?? "asset");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file" }, { status: 400 });
  }
  if (!ALLOWED_KINDS.has(kind)) {
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  }

  const isVideo = kind === "video";

  // Type + size validation per lane (image vs video).
  if (isVideo) {
    if (!STORAGE_LIMITS.allowedVideo.has(file.type)) {
      return NextResponse.json(
        { error: "Unsupported video type (mp4 / webm / mov)" },
        { status: 400 },
      );
    }
    if (file.size > STORAGE_LIMITS.maxVideoBytes) {
      return NextResponse.json(
        { error: `Video too large (max ${STORAGE_LIMITS.maxVideoBytesHuman})` },
        { status: 413 },
      );
    }
  } else {
    if (!STORAGE_LIMITS.allowedImage.has(file.type)) {
      return NextResponse.json(
        { error: "Unsupported file type" },
        { status: 400 },
      );
    }
    if (file.size > STORAGE_LIMITS.maxBytes) {
      return NextResponse.json(
        { error: `File too large (max ${STORAGE_LIMITS.maxBytesHuman})` },
        { status: 413 },
      );
    }
  }

  const ext = isVideo
    ? file.type === "video/webm"
      ? "webm"
      : file.type === "video/quicktime"
      ? "mov"
      : "mp4"
    : file.type === "image/png"
    ? "png"
    : file.type === "image/svg+xml"
    ? "svg"
    : file.type === "image/webp"
    ? "webp"
    : "jpg";

  const body = Buffer.from(await file.arrayBuffer());

  // Server-side duration backstop. The client (VideoUploader) blocks >60s, but a
  // direct multipart POST bypasses it, so re-check here from the container header.
  // A null reading means "couldn't parse" — let the byte-size cap be the backstop
  // rather than reject a possibly-valid clip.
  if (isVideo) {
    const dur = readVideoDurationSeconds(body, file.type);
    if (dur != null && dur > STORAGE_LIMITS.maxVideoDurationSec + 0.5) {
      return NextResponse.json(
        { error: `Video too long (max ${STORAGE_LIMITS.maxVideoDurationSec}s)` },
        { status: 400 },
      );
    }
  }

  try {
    const { url } = await putAsset({
      kind,
      ext,
      body,
      contentType: file.type,
      maxBytes: isVideo ? STORAGE_LIMITS.maxVideoBytes : STORAGE_LIMITS.maxBytes,
    });
    // Backwards-compatible response shape — the OrderFormSection client still
    // reads `path`, and we want it to keep working without a coordinated
    // client/server release. The URL is full-qualified for blob driver and
    // origin-relative for local driver; both work in <img src>.
    return NextResponse.json({ path: url });
  } catch (err) {
    console.error("[uploads] storage error:", err);
    return NextResponse.json(
      { error: "Upload failed" },
      { status: 500 }
    );
  }
}
