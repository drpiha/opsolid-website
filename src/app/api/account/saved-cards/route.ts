// =============================================================================
// Phase 8.3 — Saved cards list.
//
// GET /api/account/saved-cards
//   Returns the authenticated user's saved card bookmarks, newest first,
//   starred items sorted to top. Supports optional query filters:
//     ?starred=true  — only starred entries
//     ?status=<s>   — filter by CRM status
//
// CRM fields (notes, tags, metWhere, followUpAt, status, starred) are
// owner-private and never visible to the card owner being saved.
// =============================================================================

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth/require-user";
import { canPublishCardPreview } from "@/lib/card-share-visibility";
import { isRetiredSample } from "@/lib/cards/retired-samples";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  let user;
  try {
    user = await requireUser(req);
  } catch (err) {
    if (err instanceof AuthError) return err.toResponse();
    throw err;
  }

  const { searchParams } = new URL(req.url);
  const starred = searchParams.get("starred") === "true" ? true : undefined;
  const status = searchParams.get("status") ?? undefined;

  const rows = await prisma.savedCard.findMany({
    where: {
      userId: user.id,
      ...(starred !== undefined ? { starred } : {}),
      ...(status ? { status } : {}),
    },
    orderBy: [{ starred: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      notes: true,
      tags: true,
      metWhere: true,
      followUpAt: true,
      status: true,
      starred: true,
      createdAt: true,
      cardOrder: {
        select: {
          id: true,
          slug: true,
          status: true,
          visibility: true,
          contactName: true,
          photoPath: true,
          industry: true,
          city: true,
          country: true,
          cardData: true,
        },
      },
    },
  });

  const items = rows.filter((r) => !isRetiredSample(r.cardOrder.slug)).map((r) => {
    // The user's own notes stay; a card that nobody can open any more is named by its short name only.
    const open = canPublishCardPreview(r.cardOrder);
    const data = (open && r.cardOrder.cardData ? r.cardOrder.cardData : {}) as Record<string, unknown>;
    return {
      id: r.id,
      notes: r.notes,
      tags: r.tags,
      metWhere: r.metWhere,
      followUpAt: r.followUpAt,
      status: r.status,
      starred: r.starred,
      createdAt: r.createdAt,
      card: {
        id: r.cardOrder.id,
        slug: r.cardOrder.slug,
        name: open ? r.cardOrder.contactName : r.cardOrder.slug ?? "",
        title: (data.title as string) ?? null,
        company: (data.company as string) ?? null,
        photoPath: open ? r.cardOrder.photoPath : null,
        industry: open ? r.cardOrder.industry : null,
        city: open && !data.hideLocation ? r.cardOrder.city : null,
        country: open && !data.hideLocation ? r.cardOrder.country : null,
      },
    };
  });

  return NextResponse.json({ items });
}
