// =============================================================================
// POST /api/v1/auth/magic-link — issue a magic-link email.
//
// Mobile clients can't open the link directly (the link redirects to the web
// session-cookie flow), but this endpoint lets a mobile-side email entry
// trigger the same link the user will then click on their phone's mail app.
//
// Always returns 202 ("if the address is valid, we sent a link"); never
// confirms or denies user existence. Same rate limit as the cookie path.
// =============================================================================

import { NextResponse } from "next/server";
import { z } from "zod";
import { sendMagicLink } from "@/lib/auth/send-magic-link";
import { hitWindow, clientIp } from "@/lib/auth/rate-limit";
import { errorJson, readJsonBody } from "@/lib/api/v1/errors";
import { applyCors, corsPreflight } from "@/lib/api/v1/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_MAX = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000;

const RequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  // M6 follow-up: auth-email templates ship in all 7 locales (en/de/tr +
  // es/it/fr/ar). Mobile clients now forward es|it|fr|ar directly instead of
  // collapsing to "en" client-side.
  locale: z.enum(["de", "en", "tr", "es", "it", "fr", "ar"]).optional(),
});

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}

const accepted = (req: Request) =>
  applyCors(
    NextResponse.json(
      { ok: true, message: "If the address has an account or a card, a sign-in link has been sent." },
      { status: 202 },
    ),
    req,
  );

export async function POST(req: Request) {
  const ip = clientIp(req);
  const limit = hitWindow(`v1::magic::${ip}`, RATE_MAX, RATE_WINDOW_MS);
  if (!limit.ok) {
    return applyCors(
      errorJson(
        "rate_limited",
        "Too many requests. Try again later.",
        429,
        { "Retry-After": String(limit.retryAfterSeconds ?? 60) },
      ),
      req,
    );
  }

  const body = await readJsonBody(req);
  const parsed = RequestSchema.safeParse(body);
  // Even on invalid input — always 202 so probing the validator can't tell
  // valid emails from invalid ones.
  if (!parsed.success) return accepted(req);

  void sendMagicLink(parsed.data.email, parsed.data.locale);
  return accepted(req);
}
