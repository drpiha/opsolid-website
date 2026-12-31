import { isRetiredSample } from "@/lib/cards/retired-samples";

/** Share crawlers never have permission to unlock private/password cards. */
export function canPublishCardPreview(order: {
  slug: string | null;
  status: string;
  visibility: string;
  cardData: unknown;
} | null): boolean {
  if (!order || order.status !== "PUBLISHED" || order.visibility === "private" || isRetiredSample(order.slug)) return false;
  const data = order.cardData;
  return !(data && typeof data === "object" && "password" in data
    && typeof data.password === "string" && data.password.length > 0);
}

/** Only a card its owner keeps "public" may be listed by search engines; "by link only" stays reachable but unlisted. */
export function mayBeIndexed(order: Parameters<typeof canPublishCardPreview>[0]): boolean {
  return canPublishCardPreview(order) && order?.visibility === "public";
}
