// =============================================================================
// POST /api/cards/[slug]/exchange
//
// Smart Exchange — a visitor who *also* owns a published OpSolid card hits
// someone else's /c/<slug> and presses "Kartımı Gönder". This creates a
// card-to-card CardConnection row (owner = the slug being viewed, visitor =
// the visitor's own slug) so the owner can see who scanned/visited their card
// and reciprocate offline.
//
// The flow is opt-in (visitor must already own a PUBLISHED card), idempotent
// (upsert on (ownerCardId, visitorCardId) compound unique), and rate-limited
// (3 requests / hour per slug-pair). Both cards must be PUBLISHED — we 404
// otherwise so we don't leak the existence of pending/cancelled orders.
//
// Companion to /api/cards/[slug]/lead which writes a free-form CardLead row
// for visitors WITHOUT their own card. This route writes a structured
// CardConnection that links two existing cards.
// =============================================================================

import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { clientIp, hitWindow } from "@/lib/auth/rate-limit";
import { canPublishCardPreview } from "@/lib/card-share-visibility";
import { publicCardContentAccess } from "@/lib/cards/content-access";
import { smallJson } from "@/lib/small-body";
import { dispatchWebhook } from "@/lib/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ExchangeInputSchema = z.object({
  visitorSlug: z.string().trim().min(1).max(120),
  source: z.string().trim().max(60).optional(),
  campaign: z.string().trim().max(60).optional(),
  note: z.string().trim().max(500).optional(),
});

// Per-pair rate limit. The exchange surface is naturally low-abuse (both ends
// require a PUBLISHED card), but we still cap retries at 3/hour per
// (owner, visitor) pair to absorb accidental double-clicks and bot scripting.
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_MAX = 3;
const IP_LIMIT_MAX = 20;

export async function POST(
  req: Request,
  { params }: { params: { slug: string } },
) {
  const ownerSlug = params.slug;

  if (!hitWindow(`exchange::${clientIp(req)}`, IP_LIMIT_MAX, RATE_LIMIT_WINDOW_MS).ok) {
    return NextResponse.json({ error: "Zu viele Anfragen." }, { status: 429 });
  }

  const body = await smallJson(req);
  if (body === null) {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }
  const parsed = ExchangeInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Eingabe ungültig." },
      { status: 400 },
    );
  }

  const visitorSlug = parsed.data.visitorSlug;

  const owner = await prisma.cardOrder.findUnique({
    where: { slug: ownerSlug },
    select: { id: true, slug: true, status: true, visibility: true, cardData: true },
  });
  if (!owner || publicCardContentAccess(owner, { cookieHeader: req.headers.get("cookie") }) !== "allowed") {
    return NextResponse.json({ error: "Karte nicht gefunden." }, { status: 404 });
  }

  const visitor = await prisma.cardOrder.findUnique({
    where: { slug: visitorSlug },
    select: { id: true, slug: true, status: true, visibility: true, cardData: true },
  });
  // Nobody proves here that this card is theirs, so it has to be one that everybody can open anyway.
  if (!visitor || !canPublishCardPreview(visitor)) {
    return NextResponse.json({ error: "Karte nicht gefunden." }, { status: 404 });
  }

  if (owner.id === visitor.id) {
    return NextResponse.json(
      { error: "Cannot exchange with yourself." },
      { status: 400 },
    );
  }

  // Rate limit AFTER lookups so 429 doesn't leak slug existence; both cards
  // are confirmed PUBLISHED at this point so the limit is purely abuse control.
  if (!hitWindow(`exchange::${ownerSlug}::${visitorSlug}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS).ok) {
    return NextResponse.json({ error: "Zu viele Anfragen." }, { status: 429 });
  }

  const result = await prisma.cardConnection.upsert({
    where: {
      ownerCardId_visitorCardId: {
        ownerCardId: owner.id,
        visitorCardId: visitor.id,
      },
    },
    create: {
      ownerCardId: owner.id,
      visitorCardId: visitor.id,
      source: parsed.data.source,
      campaign: parsed.data.campaign,
      note: parsed.data.note,
      status: "new",
    },
    update: { updatedAt: new Date() },
  });

  // Distinguish a freshly-created row from a touched-existing one. On INSERT,
  // Prisma sets createdAt and updatedAt to the same instant; on UPDATE, the
  // row's createdAt is older than its just-bumped updatedAt. A 1ms tolerance
  // covers clock drift / DB precision quirks.
  const existing =
    result.updatedAt.getTime() - result.createdAt.getTime() > 1;

  // Only fire the outbound webhook on the first-time creation path. Repeat
  // exchanges of the same (owner, visitor) pair re-touch the existing row
  // and would otherwise duplicate-notify the customer's CRM.
  if (!existing) {
    dispatchWebhook(owner.id, "connection.created", {
      id: result.id,
      ownerCardId: result.ownerCardId,
      visitorCardId: result.visitorCardId,
      source: result.source,
      campaign: result.campaign,
      eventName: result.eventName,
      note: result.note,
      status: result.status,
      createdAt: result.createdAt.toISOString(),
    });
  }

  return NextResponse.json(
    existing ? { ok: true, existing: true } : { ok: true },
  );
}
