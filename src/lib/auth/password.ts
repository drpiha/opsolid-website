// =============================================================================
// PASSWORD HASHING — scrypt via node:crypto (no native module).
//
// WHY NOT argon2: the production image is Alpine/musl (Node 22). The `argon2`
// package is a node-gyp native module with no prebuilt binary for that
// platform/ABI, so `require("argon2")` threw at runtime and EVERY password
// signup returned 500 (every existing account was passwordless / magic-link
// because of this). scrypt is built into Node, has zero native dependencies,
// and works identically on glibc and musl — this class of failure can't recur.
//
// scrypt is an OWASP-accepted password KDF. Parameters below target ~64 MiB of
// memory per hash (matching the previous argon2 cost), heavy enough to make
// GPU cracking of a leaked hash expensive, cheap enough for login latency.
//
// The stored hash names its parameters: "scrypt$N$r$p$saltB64$hashB64".
// verifyPassword takes those of PARAMS only. Whoever raises the cost later adds
// the former parameters there, so that older hashes stay valid.
// =============================================================================

import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

// N=2^16, r=8, p=1 → ~64 MiB working memory (128 * N * r bytes).
const PARAMS = { N: 65536, r: 8, p: 1 } as const;
const KEYLEN = 32;
const SALT_BYTES = 16;
// Node's default scrypt maxmem is 32 MiB, which our N would exceed — raise the
// ceiling comfortably above the ~64 MiB the chosen params actually need.
const MAXMEM = 160 * 1024 * 1024;

const derive = (plain: string, salt: Buffer) => scrypt(plain, salt, KEYLEN, { ...PARAMS, maxmem: MAXMEM });

const PREFIX = ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, ""].join("$");

/** Hash a plaintext password with scrypt: "scrypt$N$r$p$saltB64$hashB64". */
export async function hashPassword(plain: string): Promise<string> {
  if (typeof plain !== "string" || plain.length === 0) {
    throw new Error("hashPassword: plaintext is empty");
  }
  if (plain.length > 1024) {
    // Defensive cap against pathological inputs (paste-bomb DoS) at the boundary.
    throw new Error("hashPassword: input too long");
  }
  const salt = randomBytes(SALT_BYTES);
  const derived = await derive(plain, salt);
  return `${PREFIX}${salt.toString("base64")}$${derived.toString("base64")}`;
}

/**
 * Verify a plaintext password against a stored hash. Returns false (never
 * throws) for anything hashPassword has not written, so the caller can give a
 * generic "invalid credentials" response without leaking which field was bad.
 * Comparison is constant-time.
 */
export async function verifyPassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  if (
    typeof plain !== "string" ||
    typeof hash !== "string" ||
    plain.length === 0 ||
    !hash.startsWith(PREFIX)
  ) {
    return false;
  }
  const [salt, expected] = hash.slice(PREFIX.length).split("$").map((part) => Buffer.from(part, "base64"));
  try {
    return timingSafeEqual(await derive(plain, salt), expected);
  } catch {
    return false;
  }
}
