/**
 * Sends a message to an address somebody typed into a form. The name behind it is looked up once, while connecting, and
 * only a public address is dialled; redirects are not followed and the answer is not read, only its status.
 */
import { lookup } from "node:dns";
import * as http from "node:http";
import * as https from "node:https";
import type { LookupFunction } from "node:net";
import { isPrivateAddress, validateWebhookUrl } from "@/lib/webhook-validator";

const publicLookup: LookupFunction = (hostname, options, done) =>
  lookup(hostname, options, (err, address, family) => {
    const found = Array.isArray(address) ? address.map((a) => a.address) : [address];
    done(err ?? (found.some(isPrivateAddress) ? new Error("private_ip") : null), address, family);
  });

export async function postPublic(url: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<number> {
  const checked = await validateWebhookUrl(url);
  if (!checked.ok) throw new Error(checked.reason);
  const send = url.trim().toLowerCase().startsWith("https:") ? https.request : http.request;
  return new Promise((resolve, reject) => {
    const req = send(url, { method: "POST", headers, lookup: publicLookup, signal: AbortSignal.timeout(timeoutMs) }, (res) => {
      resolve(res.statusCode ?? 0);
      res.destroy();
    });
    req.on("error", reject);
    req.end(body);
  });
}
