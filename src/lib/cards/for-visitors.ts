import { withUsableAddresses } from "@/lib/cards/addresses";

/** What a visitor receives of a card: nothing that only the server or the designer needs, and no part its owner has switched off. */
export function cardDataForVisitors<T extends object>(cardData: T): T {
  const out = { ...(withUsableAddresses(cardData) as T) } as Record<string, unknown>;
  const enabled = (key: string) => (out[key] as { enabled?: boolean } | null | undefined)?.enabled;
  for (const key of ["statusBanner", "contactForm", "tipJar"]) if (!enabled(key)) delete out[key];
  if (enabled("spotlight") === false) delete out.spotlight;
  if (out.hideLocation) delete out.location;
  delete out.password;
  delete out.designNotes;
  if (out.contactForm) {
    const { esps: _services, ...form } = out.contactForm as Record<string, unknown>;
    out.contactForm = form;
  }
  return out as T;
}
