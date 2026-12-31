// =============================================================================
// GET /api/cards/[slug]/vcard
//
// Streams a vCard 4.0 (.vcf) file for a published card. Tapped from the public
// card page's "Save Contact" button — iOS opens it in Contacts directly,
// Android offers Contacts/Gmail import, desktop browsers download the file.
//
// Photo handling:
//   - Inline base64 embed when the photo is < 1.5 MB (most cases).
//   - Otherwise, URL reference — keeps the .vcf small and avoids breaking
//     import on older devices that choke on multi-MB inline blobs.
// =============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { CardDataSchema } from "@/lib/validation";
import { buildVCard, buildVCard3, vcardFilename } from "@/lib/vcard";
import { absoluteAssetUrl } from "@/lib/storage";
import { loadOwnPicture } from "@/lib/own-picture";
import { getSiteUrl } from "@/lib/stripe";
import { publicCardContentAccess, publicCardContentCacheControl } from "@/lib/cards/content-access";
import { visitSource } from "@/lib/cards/visit-source";
import { describeSource } from "@/components/cards/smart/SmartCardSource";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INLINE_PHOTO_LIMIT = 1_500_000; // 1.5 MB

export async function GET(
  req: Request,
  { params }: { params: { slug: string } }
) {
  const order = await prisma.cardOrder.findUnique({
    where: { slug: params.slug },
  });

  const access = publicCardContentAccess(order, { cookieHeader: req.headers.get("cookie"), ownerToken: new URL(req.url).searchParams.get("token") });
  if (access === "not_found" || !order) {
    return NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  if (access === "password_required") {
    return NextResponse.json({ error: "Card is password protected" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  }

  const parsed = CardDataSchema.safeParse(order.cardData);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid card data" }, { status: 500 });
  }
  const cardData = parsed.data;

  const url = new URL(req.url);
  const sourceLabel = describeSource(await visitSource(order.id, url.searchParams.get("link")));

  const siteUrl = getSiteUrl();
  const cardPageUrl = `${siteUrl}/c/${params.slug}`;
  const photoUrl = order.photoPath
    ? absoluteAssetUrl(order.photoPath, siteUrl)
    : undefined;

  // An uploaded photo is written into the file when it is small enough. Every other photo stays an address in it, which
  // the visitor's contacts app opens or leaves out.
  const photo = await loadOwnPicture(order.photoPath, siteUrl, INLINE_PHOTO_LIMIT);
  const photoBytes = photo ? { mime: photo.mime, base64: photo.bytes.toString("base64") } : undefined;

  // A3 — ?v=3 requests vCard 3.0 for Android compatibility. SmartCard appends
  // this when isAndroidUA() is true. All other clients get 4.0 (default).
  const vcardVersion = url.searchParams.get("v");
  const builder = vcardVersion === "3" ? buildVCard3 : buildVCard;
  const vcard = builder({
    cardData,
    photoUrl: photoBytes ? undefined : photoUrl,
    photoBytes,
    cardPageUrl,
    sourceLabel,
    locale: order.locale,
  });

  // B2 — iOS Safari opens a native contact sheet when Content-Disposition is
  // `inline`; Android triggers a file download with `attachment`. For all
  // other clients (desktop browsers, no UA) `inline` is the safe default —
  // browsers either open the system contact handler or prompt a download,
  // whereas `attachment` always forces a download and breaks native contact
  // import on iOS when accessed outside of the SmartCard page.
  const ua = req.headers.get("user-agent") ?? "";
  const isAndroid = /android/i.test(ua);
  const disposition = isAndroid ? "attachment" : "inline";

  // Encoding fix: iOS Contacts ignores the HTTP `charset` when importing a
  // .vcf and falls back to Mac Roman, turning UTF-8 Turkish letters into
  // mojibake (ö → "√∂"). A leading UTF-8 BOM forces iOS to decode as UTF-8.
  // We add it only for the non-Android (iOS/desktop, vCard 4.0) path — some
  // strict older Android 3.0 parsers choke on a BOM before BEGIN:VCARD.
  const bom = isAndroid ? "" : "\uFEFF";
  const body = Buffer.from(bom + vcard, "utf-8");

  return new NextResponse(body, {
    status: 200,
    headers: {
      // B2 — text/vcard (RFC 6350 registered MIME) is required for iOS Safari
      // to open the native Contacts sheet. text/x-vcard is a legacy alias that
      // works on desktop but NOT on iOS — the OS ignores it and prompts a
      // file download instead of opening Contacts.
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": `${disposition}; filename="${vcardFilename(cardData.name)}"`,
      // Short browser cache so a "Save Contact" tap doesn't re-render the file
      // each time, but new edits propagate fast (we re-read the order on
      // every request anyway — this is just network-level caching).
      "Cache-Control": publicCardContentCacheControl(order.cardData, "public, max-age=60, must-revalidate"),
    },
  });
}
