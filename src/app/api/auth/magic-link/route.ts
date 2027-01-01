// =============================================================================
// POST /api/auth/magic-link — Faz 7.0a primary auth flow.
//
// Body: { email, locale? }
//
// Behaviour:
//   - Always returns 202 ("if the address is valid, we sent a link").
//   - An address without an account gets no mail and no account: the web-card product takes no new sign-ups.
//   - If the user exists, we issue a fresh single-use token and email it.
//   - The answer goes out before the look-up; failures are logged but never surfaced.
//
// Rate limit: 5 requests / hour / IP, and 5 mails / hour / address (src/lib/auth/send-magic-link.ts).
// =============================================================================

import { NextResponse } from "next/server";
import { z } from "zod";
import { sendMagicLink } from "@/lib/auth/send-magic-link";
import { hitWindow, clientIp } from "@/lib/auth/rate-limit";
import { errorResponse, readJson } from "../_helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_MAX = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000;

const RequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  // M6 follow-up: auth-email templates ship in all 7 locales (en/de/tr +
  // es/it/fr/ar). The order-flow emails still only ship in en/de/tr — this
  // route only feeds magic-link, so the wider list is safe.
  locale: z.enum(["de", "en", "tr", "es", "it", "fr", "ar"]).optional(),
});

const accepted = () =>
  NextResponse.json(
    { ok: true, message: "If the address has an account or a card, a sign-in link has been sent." },
    { status: 202 },
  );

export async function POST(req: Request) {
  const ip = clientIp(req);
  const limit = hitWindow(`magic::${ip}`, RATE_MAX, RATE_WINDOW_MS);
  if (!limit.ok) {
    return errorResponse(
      "rate_limited",
      "Too many requests. Try again later.",
      429,
      { "Retry-After": String(limit.retryAfterSeconds ?? 60) },
    );
  }

  const body = await readJson(req);
  const parsed = RequestSchema.safeParse(body);
  // Even on invalid input, return the same 202 so probing the validator
  // doesn't reveal whether a given email exists.
  if (!parsed.success) return accepted();
  void sendMagicLink(parsed.data.email, parsed.data.locale);
  return accepted();
}
