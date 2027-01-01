const KINDS = ["https:", "http:", "mailto:", "tel:", "sms:", "whatsapp:"];

/** What a card can link to or show: web, mail and phone addresses, and files of this site. */
export function isUsableAddress(address: string): boolean {
  try {
    return KINDS.includes(new URL(address, "https://opsolid.de").protocol);
  } catch {
    return false;
  }
}

const HOLDS_ADDRESS = /^(?:website|href|src|url|linkUrl|coverImage|mediaPath|videoPath|(?:booking|brochure|impressum|privacy|video)Url)$/;

/** An entry here is nothing without its address. */
const NEEDS_ADDRESS = new Map([["customButtons", "href"], ["embeds", "url"], ["gallery", "src"], ["media", "src"], ["webhook", "url"]]);

/** Card data as it is stored, without what is not a usable address. Everything else stays, so the card still opens. */
export function withUsableAddresses(value: unknown, key = "", parent = ""): unknown {
  if (typeof value === "string") {
    return (HOLDS_ADDRESS.test(key) || parent === "socials") && !isUsableAddress(value) ? undefined : value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => withUsableAddresses(entry, key, parent)).filter((entry) => entry !== undefined);
  }
  if (!value || typeof value !== "object") return value;
  const kept = Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [name, withUsableAddresses(inner, name, key)]).filter(([, inner]) => inner !== undefined),
  );
  const needed = NEEDS_ADDRESS.get(key);
  return needed && kept[needed] === undefined ? undefined : kept;
}
