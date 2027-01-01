// =============================================================================
// Phase 8.3 — Save / unsave a card by slug.
//
// POST   /api/cards/[slug]/save — bookmark a card (idempotent upsert)
// DELETE /api/cards/[slug]/save — remove bookmark
// GET    /api/cards/[slug]/save — check if current user has saved this card
//
// Security:
//   - Requires authentication (AuthError → 401 if not logged in).
//   - A user cannot save their own card (400 cannot_save_own_card).
//   - Private cards, and locked ones before they are unlocked, answer like a card that does not exist (404).
//   - SavedCard rows are owner-private: the card owner cannot see who saved them.
// =============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth/require-user";
import { publicCardContentAccess } from "@/lib/cards/content-access";

export const runtime = "nodejs";

// POST /api/cards/[slug]/save — bookmark a card (idempotent)
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  let user;
  try {
    user = await requireUser(req);
  } catch (err) {
    if (err instanceof AuthError) return err.toResponse();
    throw err;
  }

  const { slug } = await params;

  const card = await prisma.cardOrder.findUnique({
    where: { slug },
    select: { id: true, slug: true, status: true, visibility: true, cardData: true, userId: true },
  });

  if (card?.status === "PUBLISHED" && card.userId === user.id) {
    return NextResponse.json({ error: "cannot_save_own_card" }, { status: 400 });
  }
  if (!card || publicCardContentAccess(card, { cookieHeader: req.headers.get("cookie") }) !== "allowed") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const saved = await prisma.savedCard.upsert({
    where: { userId_cardOrderId: { userId: user.id, cardOrderId: card.id } },
    create: { userId: user.id, cardOrderId: card.id },
    update: {}, // already saved — no-op
    select: { id: true, createdAt: true },
  });

  return NextResponse.json({ saved: true, id: saved.id });
}

// DELETE /api/cards/[slug]/save — remove bookmark
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  let user;
  try {
    user = await requireUser(req);
  } catch (err) {
    if (err instanceof AuthError) return err.toResponse();
    throw err;
  }

  const { slug } = await params;

  const card = await prisma.cardOrder.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!card) return NextResponse.json({ saved: false });

  await prisma.savedCard.deleteMany({
    where: { userId: user.id, cardOrderId: card.id },
  });

  return NextResponse.json({ saved: false });
}

// GET /api/cards/[slug]/save — check if current user has saved this card
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  let user;
  try {
    user = await requireUser(req);
  } catch (err) {
    if (err instanceof AuthError) return err.toResponse();
    throw err;
  }

  const { slug } = await params;

  const card = await prisma.cardOrder.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!card) return NextResponse.json({ saved: false });

  const existing = await prisma.savedCard.findUnique({
    where: { userId_cardOrderId: { userId: user.id, cardOrderId: card.id } },
    select: { id: true },
  });

  return NextResponse.json({ saved: !!existing });
}
