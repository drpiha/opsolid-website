// =============================================================================
// /api/v1/cards — list the cards of the signed-in account.
//
// GET ?limit=&cursor= → cursor-paginated list (newest first)
//
// The web-card product is retired: cards that exist stay with their owners, new ones are made in the OpSo app.
//
// Auth: bearer-only.
// Rate limit: 60 / hour.
// =============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/auth/require-user";
import { requireBearerUser } from "@/lib/api/v1/bearer-only";
import { errorJson } from "@/lib/api/v1/errors";
import { applyCors, corsPreflight } from "@/lib/api/v1/cors";
import { rateLimit } from "@/lib/api/v1/rate-limit";
import {
  buildPage,
  decodeCursor,
  parseLimit,
} from "@/lib/api/v1/pagination";
import {
  CARD_API_SELECT,
  toApiCard,
} from "@/lib/api/v1/card-mapping";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIST_RATE_MAX = 60;
const RATE_WINDOW_MS = 60 * 60 * 1000;

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  try {
    const user = await requireBearerUser(req);

    const limit = rateLimit("cards:list", req, user, LIST_RATE_MAX, RATE_WINDOW_MS);
    if (!limit.ok) {
      return applyCors(
        errorJson("rate_limited", "Too many requests.", 429, {
          "Retry-After": String(limit.retryAfterSeconds ?? 60),
        }),
        req,
      );
    }

    const url = new URL(req.url);
    const pageLimit = parseLimit(url.searchParams.get("limit"));
    const cursor = decodeCursor(url.searchParams.get("cursor"));

    // Cursor-based pagination: fetch limit+1 to compute nextCursor; order by
    // (createdAt DESC, id DESC) for a stable total order. The cursor predicate
    // uses the lexicographic equivalent of "anything strictly older than the
    // last seen row".
    const where = cursor
      ? {
          userId: user.id,
          OR: [
            { createdAt: { lt: new Date(cursor.ts) } },
            {
              createdAt: new Date(cursor.ts),
              id: { lt: cursor.id },
            },
          ],
        }
      : { userId: user.id };

    const rows = await prisma.cardOrder.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageLimit + 1,
      select: CARD_API_SELECT,
    });

    const page = buildPage(rows, pageLimit);

    return applyCors(
      NextResponse.json(
        {
          items: page.items.map(toApiCard),
          nextCursor: page.nextCursor,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      ),
      req,
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return applyCors(
        errorJson(err.code, "Authentication required.", err.status),
        req,
      );
    }
    return applyCors(errorJson("server_error", "Internal error.", 500), req);
  }
}
