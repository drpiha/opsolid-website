// =============================================================================
// GET /api/v1/cards/[id]/vcard — public vCard 4.0 download by card ID.
//
// Companion to the slug-keyed /api/cards/[slug]/vcard route. Where that route
// is keyed on the public slug (used by the share drawer + native viewer), this
// one is keyed on the card.id and lives under /api/v1 so it composes with the
// other versioned endpoints (mobile clients fetching by id, the public card
// page button, etc.).
//
// Access rules mirror the public card page (`/c/[slug]`):
//   - Card must be CardOrder.status === PUBLISHED.
//   - visibility === "private" → 404.
//   - cardData.password set: requires either ?token=<editToken> for owner
//     bypass OR a valid `verso_unlock_<slug>` cookie set by /unlock.
//
// Auth: none — this is a public endpoint. CORS allowlist applies.
//
// Returns: text/vcard; charset=utf-8 with `Content-Disposition: attachment`
// and a sanitized `verso-<slug>.vcf` filename. Cache-Control: 5 minutes,
// since saved cards may be re-edited and Contacts apps don't refresh on
// their own anyway.
// =============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { CardDataSchema } from "@/lib/validation";
import { applyCors, corsPreflight } from "@/lib/api/v1/cors";
import { errorJson } from "@/lib/api/v1/errors";
import { loadOwnPicture } from "@/lib/own-picture";
import { getSiteUrl } from "@/lib/stripe";
import { publicCardContentAccess, publicCardContentCacheControl } from "@/lib/cards/content-access";
import { formatVCard, vcardDownloadFilename } from "@/lib/vcard-public";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID_RE = /^[a-z0-9_-]{8,40}$/i;

// Hard cap on inline-embedded photo bytes. The task brief specifies 200 KB —
// keeps the .vcf small enough that all major Contacts importers (iOS, Android,
// Outlook, macOS) accept it without truncation.
const INLINE_PHOTO_LIMIT = 200_000;

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  if (!ID_RE.test(params.id)) {
    return applyCors(errorJson("not_found", "Card not found.", 404), req);
  }

  const order = await prisma.cardOrder.findUnique({
    where: { id: params.id },
  });

  const access = publicCardContentAccess(order, { cookieHeader: req.headers.get("cookie"), ownerToken: new URL(req.url).searchParams.get("token") });
  if (access === "not_found" || !order) {
    return applyCors(errorJson("not_found", "Card not found.", 404, { "Cache-Control": "no-store" }), req);
  }
  if (access === "password_required") {
    return applyCors(errorJson("password_required", "Card is password protected.", 401, { "Cache-Control": "private, no-store" }), req);
  }

  const parsed = CardDataSchema.safeParse(order.cardData);
  if (!parsed.success) {
    return applyCors(
      errorJson("card_invalid", "Card data invalid.", 422),
      req,
    );
  }
  const cardData = parsed.data;

  // An uploaded photo goes into the file when it is small enough; otherwise the file stays slim and has none.
  const siteUrl = getSiteUrl();
  const photo = await loadOwnPicture(order.photoPath, siteUrl, INLINE_PHOTO_LIMIT);
  const photoBytes = photo ? { mime: photo.mime, base64: photo.bytes.toString("base64") } : undefined;

  const cardPageUrl = `${siteUrl.replace(/\/$/, "")}/c/${order.slug ?? ""}`;
  const vcard = formatVCard({
    cardData,
    photoBytes,
    cardPageUrl,
    revIso: order.updatedAt.toISOString(),
  });

  // Leading UTF-8 BOM so iOS Contacts decodes the .vcf as UTF-8 instead of
  // falling back to Mac Roman (which mangles Turkish letters: ö → "√∂").
  const body = Buffer.from("\uFEFF" + vcard, "utf-8");

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": `attachment; filename="${vcardDownloadFilename(order.slug ?? "card")}"`,
      // 5-minute cache — cards may update, but a freshly-edited card whose
      // owner re-shares the link benefits from a quick refresh on their end.
      "Cache-Control": publicCardContentCacheControl(order.cardData, "public, max-age=300"),
    },
  });
}
