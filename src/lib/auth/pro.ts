// =============================================================================
// M5 — Pro tier helper.
//
// Single source of truth for "is this user a Pro subscriber?". Reads the
// denormalised `User.proSince` mirror that the Stripe webhook flips on
// active/cancelled. Never read `userSubscription.status` from feature gates
// directly — the mirror keeps the check a single column read.
//
// Free tier: basic analytics.
// Pro tier:  custom domain + advanced analytics + HTML export + tip jar +
//            password protection.
// =============================================================================

/**
 * Resolve effective Pro status for a user.
 *
 * Two sources flip a user to Pro:
 *  - proSince column (Stripe webhook + admin grant + promo redeem all write here)
 *  - role === 'ADMIN' — operators always have Pro features so they can test/
 *    support without a Stripe subscription. Admin status is granted manually
 *    via scripts/seed-admin.ts and is not transient.
 *
 * Both reads are denormalised on the User row, so this stays a single column
 * read inside the request transaction.
 */
export function isPro(user: {
  proSince: Date | null;
  role?: string | null;
}): boolean {
  if (user.role === "ADMIN") return true;
  return user.proSince !== null && user.proSince <= new Date();
}
