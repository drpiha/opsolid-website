import names from "@/config/retired-sample-cards.json";

const RETIRED = new Set<string>(names);

/** The sample cards of the retired web-card product. next.config.mjs answers their addresses; this is for every other way to a card. */
export const isRetiredSample = (slug: string | null | undefined): boolean => !!slug && RETIRED.has(slug);
