import { hitWindow, withinTotal } from "@/lib/auth/rate-limit";
import { uploadTooLarge } from "@/lib/small-body";
import { isEditable } from "@/lib/validation";

const HOUR = 60 * 60 * 1000;
const FILES_PER_HOUR = 60;
const BYTES_PER_DAY = 500 * 1024 * 1024;

/** For every route that stores an owner's file, before the file is read: the status to answer with, or null to go on. */
export function uploadRefusal(req: Request, card: { id: string; status: string }, maxFileBytes: number): 409 | 413 | 429 | null {
  if (!isEditable(card.status)) return 409;
  if (uploadTooLarge(req, maxFileBytes)) return 413;
  const key = `upload::${card.id}`;
  const free = hitWindow(key, FILES_PER_HOUR, HOUR).ok && withinTotal(key, Number(req.headers.get("content-length")), BYTES_PER_DAY, 24 * HOUR);
  return free ? null : 429;
}
