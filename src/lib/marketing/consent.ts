// =============================================================================
// MARKETING CONSENT — GDPR / §7 UWG double-opt-in (DOI) service layer.
//
// Germany requires prior express opt-in (Einwilligung, §7 UWG) before any
// marketing email may be sent, and double-opt-in is the norm. The data given
// to create an account / card is NOT consent to be marketed to (purpose
// limitation), so consent was captured SEPARATELY (unticked checkbox at sign-up)
// and confirmed via a DOI email. Only rows with status="confirmed" are usable
// for marketing later. The sign-up is retired: no new consent is recorded and no
// DOI mail is sent; what remains answers the links in mails already sent.
//
// Lifecycle:
//   confirmMarketingConsent()→ token → "confirmed" | "already" | "invalid"
//   unsubscribeMarketingConsent() → token → "unsubscribed" | "invalid"
//
// All actions are by-token only (256-bit hex, node:crypto). Email is lowercased
// by the caller; we also lowercase defensively. The exact checkbox wording the
// user agreed to is stored in `consentText` (+ `consentVersion`) for the
// consent log (Nachweis).
//
// SERVER-ONLY. The verbatim checkbox copy people agreed to is kept in `./copy`.
// =============================================================================

import { prisma } from "@/lib/prisma";

export {
  MARKETING_CONSENT_TEXT_VERSION,
  MARKETING_CHECKBOX_TEXT,
  marketingCheckboxText,
} from "./copy";

/**
 * Lifetime of a pending DOI confirmation link, in days. After this window an
 * unconfirmed opt-in is treated as lapsed and the confirm link no longer works
 * (the user must opt in again). The exact window is a legal judgement call and
 * is PENDING COUNSEL — common practice is 24h–30d; 14 days is a conservative
 * placeholder aligned with the §355 BGB withdrawal period already used here.
 */
export const MARKETING_DOI_EXPIRY_DAYS = 14;

const DOI_EXPIRY_MS = MARKETING_DOI_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

export type ConfirmResult = "confirmed" | "already" | "invalid";

/**
 * Confirm a pending opt-in by token (the DOI step).
 *
 * Atomic + token-scoped: a single `updateMany` flips ONLY a row that is
 * (token AND status="pending" AND created within the DOI window) to confirmed.
 * This closes the read-then-update race where a token rotated between read and
 * write could confirm the wrong row.
 *   - exactly 1 row updated → "confirmed"
 *   - 0 rows updated → disambiguate via a token lookup:
 *       • status already "confirmed" → "already"
 *       • lapsed (pending but older than the window) / unsubscribed / no row
 *         → "invalid"
 */
export async function confirmMarketingConsent(
  token: string,
): Promise<ConfirmResult> {
  if (!token) return "invalid";

  const cutoff = new Date(Date.now() - DOI_EXPIRY_MS);

  const { count } = await prisma.marketingConsent.updateMany({
    where: { token, status: "pending", createdAt: { gte: cutoff } },
    data: { status: "confirmed", confirmedAt: new Date() },
  });
  if (count === 1) return "confirmed";

  // Nothing flipped — figure out why without leaking email existence.
  const row = await prisma.marketingConsent.findUnique({
    where: { token },
    select: { status: true },
  });
  if (row?.status === "confirmed") return "already";
  // Unknown token, lapsed pending, or unsubscribed — treat all as invalid.
  return "invalid";
}

export type UnsubscribeResult = "unsubscribed" | "invalid";

/**
 * Unsubscribe by token. Intentionally lenient / idempotent: any existing row
 * (pending, confirmed, or already-unsubscribed) is set to "unsubscribed" so a
 * second click on the same link still reports success.
 *
 * Atomic + token-scoped: a single `updateMany` on the token both checks
 * existence and applies the change, with no read-then-update window.
 *   - count > 0 → "unsubscribed"
 *   - count === 0 (no such token) → "invalid"
 */
export async function unsubscribeMarketingConsent(
  token: string,
): Promise<UnsubscribeResult> {
  if (!token) return "invalid";

  const { count } = await prisma.marketingConsent.updateMany({
    where: { token },
    data: { status: "unsubscribed", unsubscribedAt: new Date() },
  });

  return count > 0 ? "unsubscribed" : "invalid";
}
