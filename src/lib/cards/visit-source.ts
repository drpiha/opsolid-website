import { prisma } from "@/lib/prisma";
import { readSourceFromSearchParams, type SmartCardSource } from "@/components/cards/smart/SmartCardSource";

/**
 * Where a visitor comes from, as the card and its contact file name it: in the words that the card's owner gave to the
 * short link. `link` is the code that /l/<code> adds to the address. All other words in an address stay out of a card,
 * because anybody can write them.
 */
export async function visitSource(orderId: string, link: unknown): Promise<SmartCardSource> {
  if (typeof link !== "string" || !link || link.length > 64) return {};
  const row = await prisma.cardLink.findFirst({
    where: { code: link, orderId },
    select: { source: true, campaign: true, medium: true, eventName: true },
  });
  if (!row) return {};
  const word = (stored: string | null) => stored ?? undefined;
  return readSourceFromSearchParams({ src: word(row.source), campaign: word(row.campaign), medium: word(row.medium), event: word(row.eventName), link });
}
