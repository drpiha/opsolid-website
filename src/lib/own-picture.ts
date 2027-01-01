/**
 * Pictures of a card that the server opens itself, for the contact file, the share pictures and the QR code. It opens
 * files of our own upload folder, or of the blob store that stood in for it, and nothing else. Any other address on a
 * card stays what it is: a picture for the visitor's browser.
 */
import { readUpTo } from "@/lib/small-body";

const UPLOADED = /^\/(?:api\/)?uploads\/cards\/[a-z0-9]{1,64}\/[a-z0-9][a-z0-9_-]{0,119}\.(?:jpe?g|png|webp)$/i;
const BLOB = /^https:\/\/[a-z0-9]{1,64}\.public\.blob\.vercel-storage\.com\/cards\/[a-z0-9]{1,64}\/[a-z0-9][a-z0-9_-]{0,119}\.(?:jpe?g|png|webp)$/i;
const MAX_BYTES = 5 * 1024 * 1024; // the ceiling of a picture upload, src/lib/storage.ts
const DEADLINE_MS = 5_000;
const MAX_PIXELS = 26_000_000; // the largest photo of a usual camera or phone; a small file can state far more

export interface OwnPicture {
  mime: string;
  bytes: Buffer;
}

/** The full address of an uploaded picture; null for every other value. */
export function ownPictureUrl(stored: string | null | undefined, siteUrl: string): string | null {
  if (!stored) return null;
  const site = siteUrl.replace(/\/$/, "");
  const path = stored.startsWith(`${site}/`) ? stored.slice(site.length) : stored;
  if (UPLOADED.test(path)) return site + path;
  return BLOB.test(stored) ? stored : null;
}

/** On save: a card keeps the picture it has, and a new one must be an upload. */
export function mayBecomePicture(next: string | null | undefined, current: string | null, siteUrl: string): boolean {
  return !next || next === current || ownPictureUrl(next, siteUrl) !== null;
}

function pictureType(bytes: Buffer): string | null {
  const text = (from: number, to: number) => bytes.toString("latin1", from, to);
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (text(0, 3) === "\xff\xd8\xff") return "image/jpeg";
  return text(0, 4) === "RIFF" && text(8, 12) === "WEBP" ? "image/webp" : null;
}

/** Width times height as the file states it. Reading past the end of a broken file throws. */
function pixels(bytes: Buffer, mime: string): number {
  if (mime === "image/png") return bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
  if (mime === "image/webp") {
    const kind = bytes.toString("latin1", 12, 16);
    if (kind === "VP8X") return (bytes.readUIntLE(24, 3) + 1) * (bytes.readUIntLE(27, 3) + 1);
    if (kind === "VP8L") return ((bytes.readUInt32LE(21) & 0x3fff) + 1) * (((bytes.readUInt32LE(21) >>> 14) & 0x3fff) + 1);
    return (bytes.readUInt16LE(26) & 0x3fff) * (bytes.readUInt16LE(28) & 0x3fff);
  }
  // JPEG: one segment after the other, up to the frame header (C0 to CF without C4, C8 and CC), which names the size.
  let at = 2;
  while (bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return bytes.readUInt16BE(at + 5) * bytes.readUInt16BE(at + 7);
    at += marker === 0xff ? 1 : 2 + bytes.readUInt16BE(at + 2);
  }
  return 0;
}

/** Null when the picture is not ours, not there, larger than `maxBytes` or MAX_PIXELS, too slow or no picture at all. */
export async function loadOwnPicture(stored: string | null | undefined, siteUrl: string, maxBytes = MAX_BYTES): Promise<OwnPicture | null> {
  const url = ownPictureUrl(stored, siteUrl);
  if (!url) return null;
  try {
    const res = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(DEADLINE_MS) });
    if (!res.ok || Number(res.headers.get("content-length")) > maxBytes) {
      await res.body?.cancel();
      return null;
    }
    const read = await readUpTo(res.body, maxBytes);
    const bytes = read && Buffer.from(read.buffer, read.byteOffset, read.byteLength);
    const mime = bytes && pictureType(bytes);
    const area = mime ? pixels(bytes, mime) : 0;
    return mime && area > 0 && area <= MAX_PIXELS ? { mime, bytes } : null;
  } catch {
    return null;
  }
}

/** For next/og, which draws PNG and JPEG. It leaves out a photo it cannot read; a WebP would cost the whole picture. */
export const pictureDataUrl = (picture: OwnPicture | null): string | null =>
  picture && picture.mime !== "image/webp" ? `data:${picture.mime};base64,${picture.bytes.toString("base64")}` : null;
