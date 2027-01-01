/** Bodies with a ceiling. These readers stop at `max` bytes and answer null. */
export async function readUpTo(body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array | null> {
  const reader = body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

export async function smallText(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? "0") > max) return null;
  try {
    const bytes = await readUpTo(request.body, max);
    return bytes && new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export async function smallJson(request: Request, max = 4096): Promise<unknown | null> {
  try {
    const text = await smallText(request, max);
    return text === null ? null : (JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/**
 * For multipart uploads, before `formData()` reads them: true when the sender does not say how large the request is
 * or it is over `maxFileBytes` plus the form's own overhead. Node never reads past the declared length.
 */
export function uploadTooLarge(request: Request, maxFileBytes: number): boolean {
  const declared = Number(request.headers.get("content-length") ?? "");
  return !Number.isInteger(declared) || declared <= 0 || declared > maxFileBytes + 64 * 1024;
}
