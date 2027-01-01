import { clientIp, hitWindow } from "@/lib/auth/rate-limit";

const KEPT_FOR = 10 * 60 * 1000;
const KEPT_BYTES = 40 * 1024 * 1024;
const KEPT = 200;
const WAITING = 40;
const WAITING_PER_VISITOR = 6;
const LONGEST = 10 * 1000; // next/og fetches the letters it lacks from outside, and waits for them without an end
const PAUSE_AFTER_FAILURE = 2 * 60 * 1000;
const PER_VISITOR_AND_HOUR = 300;

/** Without bytes: drawing it failed, and is not tried again for a while. */
type Picture = { bytes: ArrayBuffer | null; type: string; until: number };
const kept = new Map<string, Picture>();
const drawing = new Map<string, { visitor: string; picture: Promise<Picture> }>();
let last: Promise<void> = Promise.resolve();

function keep(key: string, picture: Picture) {
  kept.delete(key);
  kept.set(key, picture);
  let total = 0;
  Array.from(kept).reverse().forEach(([other, { bytes }], i) => {
    total += bytes?.byteLength ?? 0;
    if (i >= KEPT || total > KEPT_BYTES) kept.delete(other);
  });
}

async function drawInTurn(key: string, draw: () => Promise<Response>): Promise<Picture> {
  const turn = last;
  let next = () => {};
  last = new Promise((resolve) => { next = resolve; });
  await turn;
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => { timer = setTimeout(reject, LONGEST, new Error("A picture took too long.")); });
  const drawn = async () => {
    const res = await draw();
    return { bytes: await res.arrayBuffer(), type: res.headers.get("content-type") ?? "image/png" };
  };
  let picture: Picture | undefined;
  try {
    picture = { ...(await Promise.race([drawn(), tooLong])), until: Date.now() + KEPT_FOR };
    return picture;
  } finally {
    clearTimeout(timer);
    keep(key, picture ?? { bytes: null, type: "", until: Date.now() + PAUSE_AFTER_FAILURE });
    drawing.delete(key);
    setTimeout(next, Math.min(Date.now() - started, 1000));
  }
}

/**
 * A picture of a card that anybody may ask for, as often as they like. Drawing one takes the thread that answers every
 * page, so each is drawn once and kept for ten minutes. They are drawn one at a time, with as much rest after each as
 * it took: half of the time stays free for the pages.
 *
 * `shows` names all that the picture depends on. The caller has just read the card and checked that it is open.
 */
export async function drawnOnce(req: Request, shows: unknown[], draw: () => Promise<Response>): Promise<Response> {
  const key = JSON.stringify(shows);
  const busy = () => new Response("Busy", { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } });
  const known = kept.get(key);
  let picture = known && known.until > Date.now() ? known : drawing.get(key)?.picture;
  if (!picture) {
    const visitor = clientIp(req);
    const waiting = Array.from(drawing.values()).filter((other) => other.visitor === visitor).length;
    if (drawing.size >= WAITING || waiting >= WAITING_PER_VISITOR || !hitWindow(`draw::${visitor}`, PER_VISITOR_AND_HOUR, 60 * 60 * 1000).ok) return busy();
    picture = drawInTurn(key, draw);
    drawing.set(key, { visitor, picture });
  }
  const { bytes, type } = await picture;
  if (!bytes) return busy();
  return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": "no-store, max-age=0" } });
}
