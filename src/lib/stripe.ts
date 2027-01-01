import Stripe from "stripe";

const secretKey = process.env.STRIPE_SECRET_KEY;

// The Stripe SDK is instantiated eagerly so route modules can import `stripe`
// at the top level. Missing key surfaces as a runtime auth error on the first
// real API call — we deliberately do NOT throw here because Next.js evaluates
// route modules during `next build` page-data collection, and the build env
// (docker builder stage, CI) often has no STRIPE_SECRET_KEY available.
export const stripe = new Stripe(secretKey ?? "sk_test_placeholder_for_build", {
  typescript: true,
});

export function getSiteUrl(): string {
  // Self-hosted on the Hostinger VPS: NEXT_PUBLIC_SITE_URL (= https://opsolid.de)
  // is set in the container env. Localhost is the dev fallback.
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/**
 * Verifies a Stripe webhook signature. Throws on invalid.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  webhookSecret: string
): Stripe.Event {
  return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
}
