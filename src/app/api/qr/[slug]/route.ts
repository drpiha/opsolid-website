// =============================================================================
// GET /api/qr/[slug]?style=rounded&logo=1&primary=15120F&accent=E8A252&format=png
//
// Streams a styled QR code for the published card at /c/[slug]. Style + colors
// can be overridden via query for one-off renders (e.g. WhatsApp 1:1 OG with
// a different palette than the saved one), or omitted to use the order's
// persisted `qrStyle`.
//
// Output: image/png by default, image/svg+xml when ?format=svg.
//
// Center overlay: when ?logo=1 is set we use the order's logoPath; when ?photo=1
// we use photoPath. They're mutually exclusive (logo wins if both set).
//
// Caching: drawn once and kept in memory (src/lib/cards/drawn-once.ts); a
// change of the card makes a new one.
// =============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canPublishCardPreview } from "@/lib/card-share-visibility";
import { renderQr } from "@/lib/qr/styled-server";
import { getPreset } from "@/lib/qr/presets";
import { drawnOnce } from "@/lib/cards/drawn-once";
import { loadOwnPicture, ownPictureUrl, pictureDataUrl } from "@/lib/own-picture";
import { getSiteUrl } from "@/lib/stripe";
import { publicCardUrlFor } from "@/lib/card-host";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SavedQrStyle {
  preset?: string;
  primary?: string;
  accent?: string;
  withLogo?: boolean;
  withPhoto?: boolean;
  ai?: { generatedUrl?: string };
  // Set after the customer confirms a client-rendered QR — the QR endpoint
  // 302-redirects to this so OG/share images show the exact same artwork.
  savedUrl?: string;
}

function pickHex(query: string | null, fallback?: string | null): string | undefined {
  if (!query) return fallback ?? undefined;
  const cleaned = query.replace(/^#/, "").trim();
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned}` : fallback ?? undefined;
}

export async function GET(
  req: Request,
  { params }: { params: { slug: string } }
) {
  const { searchParams } = new URL(req.url);

  const order = await prisma.cardOrder.findUnique({
    where: { slug: params.slug },
  });
  if (!order || !canPublishCardPreview(order)) {
    return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const saved = (order.qrStyle ?? null) as SavedQrStyle | null;

  // Fast path 1: AI Art QR (Replicate-generated PNG already in storage).
  // We let the client request it explicitly via ?ai=1 to avoid surprise
  // redirects when a designer or admin grabs the "raw" QR.
  const siteUrl = getSiteUrl();
  const artUrl = ownPictureUrl(saved?.ai?.generatedUrl, siteUrl);
  if (searchParams.get("ai") === "1" && artUrl) {
    return NextResponse.redirect(artUrl, 302);
  }

  // Fast path 2: client-rendered + saved QR (the "real" customer QR).
  // Skip when the caller is asking for a one-off override (any style/color
  // query param signals "render fresh, not the saved one").
  const wantsOverride =
    searchParams.has("style") ||
    searchParams.has("primary") ||
    searchParams.has("accent") ||
    searchParams.has("format");
  const savedUrl = ownPictureUrl(saved?.savedUrl, siteUrl);
  if (!wantsOverride && savedUrl) {
    return NextResponse.redirect(savedUrl, 302);
  }

  // Slow path: server-render fresh. Resolve preset + colors from query first,
  // then fall back to the saved style, then to defaults inside `renderQr`.
  const preset = searchParams.get("style") ?? saved?.preset ?? "rounded";
  const primary =
    pickHex(searchParams.get("primary"), saved?.primary ?? order.brandPrimaryHex) ??
    undefined;
  const accent =
    pickHex(searchParams.get("accent"), saved?.accent ?? order.brandAccentHex) ??
    undefined;
  const format = searchParams.get("format") === "svg" ? "svg" : "png";
  const sizeParam = parseInt(searchParams.get("size") ?? "", 10);
  const size = Number.isFinite(sizeParam) && sizeParam > 0 && sizeParam <= 1024
    ? sizeParam
    : undefined;

  // Center overlay: prefer logo, fall back to photo. Caller controls with
  // ?logo=1 / ?photo=1, but we also honour the persisted preferences.
  const wantsLogo =
    searchParams.get("logo") === "1" ||
    (searchParams.get("logo") === null && saved?.withLogo);
  const wantsPhoto =
    !wantsLogo &&
    (searchParams.get("photo") === "1" ||
      (searchParams.get("photo") === null && saved?.withPhoto));

  const centerPath = wantsLogo ? order.logoPath : wantsPhoto ? order.photoPath : null;

  // Default QR target: canonical card host. When ?code=… is supplied the
  // QR encodes the short-link URL (go.opsolid.de/<code>) instead, so each
  // distribution channel (NFC card, Instagram bio, trade-fair signage…) can
  // own its own QR with per-source scan tracking.
  const codeParam = (searchParams.get("code") ?? "").trim();
  // Card URL resolution lives in src/lib/card-host.ts: canonical
  // opsolid.de/c/<slug> unless NEXT_PUBLIC_CARD_HOST is set AND explicitly
  // verified via CARD_HOST_VERIFIED=true — the bare `card.opsolid.de`
  // value used to 404 because that host routes to the separate Verso app.
  const shortHost = process.env.NEXT_PUBLIC_SHORT_HOST?.trim() || "go.opsolid.de";
  const data =
    codeParam && /^[a-z0-9-]{3,64}$/.test(codeParam)
      ? `https://${shortHost}/${codeParam}`
      : publicCardUrlFor(params.slug);

  try {
    return await drawnOnce(req, ["qr", order.id, order.updatedAt, data, getPreset(preset), primary, accent, format, size, centerPath], async () => {
      const centerImage = pictureDataUrl(await loadOwnPicture(centerPath, siteUrl));
      const { bytes, contentType } = await renderQr({ data, preset, primary, accent, format, centerImage, size });
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": contentType } });
    });
  } catch (err) {
    console.error("[qr] render failed:", err);
    return new NextResponse("QR render failed", { status: 500 });
  }
}
