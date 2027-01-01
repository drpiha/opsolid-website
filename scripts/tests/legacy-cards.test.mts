/**
 * The web-card product is retired: existing cards and accounts keep working for their owners, nothing new is made here.
 * These checks read the source, so a later change that brings a way in back, or adds a route without a check, fails.
 */
import assert from "node:assert/strict";
import { createHmac, scryptSync } from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire, syncBuiltinESMExports } from "node:module";
import test from "node:test";

import * as limitMod from "../../src/lib/auth/rate-limit.ts";
import * as bodyMod from "../../src/lib/small-body.ts";
import * as accessMod from "../../src/lib/cards/content-access.ts";
import * as uploadMod from "../../src/lib/cards/owner-upload.ts";
import * as shareMod from "../../src/lib/card-share-visibility.ts";
import * as pictureMod from "../../src/lib/own-picture.ts";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import jsQR from "jsqr";
import * as postMod from "../../src/lib/post-public.ts";
import * as qrMod from "../../src/lib/qr/styled-server.ts";
import * as addressMod from "../../src/lib/webhook-validator.ts";
import * as visitorMod from "../../src/lib/cards/for-visitors.ts";
import * as cookieMod from "../../src/lib/cards/unlock-cookie.ts";
import * as jwtMod from "../../src/lib/auth/jwt.ts";
import { NextRequest } from "next/server";
import samples from "../../src/config/retired-sample-cards.json" with { type: "json" };

const unwrap = <T,>(m: unknown): T => ((m as { default?: T }).default ?? m) as T;
const { clientIp, hitWindow, withinTotal } = unwrap<typeof import("../../src/lib/auth/rate-limit.ts")>(limitMod);
const { smallText, uploadTooLarge } = unwrap<typeof import("../../src/lib/small-body.ts")>(bodyMod);
const { publicCardContentAccess } = unwrap<typeof import("../../src/lib/cards/content-access.ts")>(accessMod);
const { uploadRefusal } = unwrap<typeof import("../../src/lib/cards/owner-upload.ts")>(uploadMod);
const { canPublishCardPreview } = unwrap<typeof import("../../src/lib/card-share-visibility.ts")>(shareMod);
const { loadOwnPicture, mayBecomePicture, ownPictureUrl, pictureDataUrl } = unwrap<typeof import("../../src/lib/own-picture.ts")>(pictureMod);
const { postPublic } = unwrap<typeof import("../../src/lib/post-public.ts")>(postMod);
const { renderQr } = unwrap<typeof import("../../src/lib/qr/styled-server.ts")>(qrMod);
const { isPrivateAddress } = unwrap<typeof import("../../src/lib/webhook-validator.ts")>(addressMod);
const { cardDataForVisitors } = unwrap<typeof import("../../src/lib/cards/for-visitors.ts")>(visitorMod);
const { signUnlockCookie, unlockCookieName } = unwrap<typeof import("../../src/lib/cards/unlock-cookie.ts")>(cookieMod);
const { signAccessToken } = unwrap<typeof import("../../src/lib/auth/jwt.ts")>(jwtMod);

const ROOT = path.resolve(import.meta.dirname, "../..");
const APP = path.join(ROOT, "src/app");
const SITE = "https://opsolid.de";
const ts = createRequire(import.meta.url)("typescript") as typeof import("typescript");
const plain = ts.createPrinter({ removeComments: true });
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? (d.name === "generated" ? [] : walk(path.join(dir, d.name))) : [path.join(dir, d.name)]));
/** Every source file as the compiler sees it: comments are gone, so none of them can satisfy or upset a check. */
const source = walk(path.join(ROOT, "src")).filter((f) => /\.tsx?$/.test(f)).map((f) => {
  const tree = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.ES2022, true);
  return { file: path.relative(ROOT, f), tree, text: plain.printFile(tree) };
});

test("nothing in the source makes a card, and one place an account: for the owner of a card that has none", () => {
  const made: string[] = [];
  for (const { file, text } of source) {
    for (const [call] of text.matchAll(/\b(cardOrder|user)\b["'`]?\]?\s*\??\.\s*(create\w*|upsert)\b/g)) made.push(`${file} ${call}`);
    assert.doesNotMatch(text, /\bconnectOrCreate\b|\$executeRaw|\binsert\s+into\b|\b(user|order|cardOrder|card)\s*:\s*\{\s*create\b/i, file);
  }
  assert.deepEqual(made, ["src/lib/auth/card-claim.ts user.upsert"]);
});

test("the pages and routes that made cards and accounts are gone", () => {
  for (const gone of [
    "[locale]/products", "[locale]/card/new", "[locale]/onboarding", "[locale]/discover", "[locale]/(auth)/signup", "[locale]/c", "[locale]/card-preview",
    "api/orders", "api/onboarding", "api/auth/signup", "api/discover", "api/v1/discover", "api/v1/enrichment", "api/v1/cards/draft-from-image", "api/v1/cards/draft-from-url",
    "api/v1/public/cards/[slug]/leads", "api/v1/contacts/sample-seed",
  ]) {
    assert.ok(!fs.existsSync(path.join(ROOT, "src/app", gone)), gone);
  }
});

/** Routes anybody may call: sign-in, the forms of the site, the contact form of a card, and senders that sign their messages. */
const STRANGERS = new Set([
  "auth/login", "auth/logout", "auth/magic-link", "auth/refresh",
  "v1/auth/google", "v1/auth/login", "v1/auth/logout", "v1/auth/magic-link", "v1/auth/magic-link/verify", "v1/auth/refresh",
  "contact", "opso/[action]", "opso/card-preview", "opso/card-reservation",
  "card/edit/[orderId]/resend-link", "cards/[slug]/exchange", "cards/[slug]/lead", "cards/[slug]/tip", "cards/[slug]/unlock",
  "webhooks/cal", "webhooks/stripe", "voice/webhooks/retell", "voice/webhooks/vapi",
]);
/** Routes with a secret of their own instead of a session or an edit link. */
const OWN_SECRET: Record<string, RegExp> = {
  "inbox/webhooks/email/[channelId]": /!config\.webhookSecret \|\| secret !== config\.webhookSecret/,
  "inbox/webhooks/telegram/[channelId]": /providedSecret !== config\.secretToken/,
  "inbox/webhooks/whatsapp/[channelId]": /!config\.webhookSecret \|\| secret !== config\.webhookSecret/,
  "qr/ai-generate": /editToken/,
  "cron/retention": /CRON_SECRET/,
};
const GUARD = /\b(requireUser|requireAdmin|requireBearerUser|requireEditToken|requireCardEditAccess|requireTenantToken|requireVoiceAdmin\w*|authorizeM2M|authorize|checkToken)\(/;
/** Every method that changes something, in every route under src/app, with its own code only. */
const changing = source.filter(({ file }) => /^src\/app\/.*\/route\.tsx?$/.test(file)).flatMap(({ file, tree, text }) => {
  const route = path.dirname(path.relative("src/app/api", file));
  return tree.statements.flatMap((s) => {
    if (ts.isExportDeclaration(s)) return [{ route, method: s.getText(), own: "", param: "req", text }];
    if (!ts.canHaveModifiers(s) || !ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return [];
    const parts = ts.isFunctionDeclaration(s) ? [s] : ts.isVariableStatement(s) ? [...s.declarationList.declarations] : [];
    return parts.map((node) => ({
      route, method: node.name?.getText() ?? "", own: plain.printNode(ts.EmitHint.Unspecified, node, tree),
      param: (ts.isFunctionDeclaration(node) && node.parameters[0]?.name.getText()) || "req", text,
    }));
  });
}).filter(({ method }) => /^(POST|PUT|PATCH|DELETE|export)\b/.test(method));

test("every method that changes something asks who is calling, or is on the short list for strangers", () => {
  assert.ok(changing.length > 120, `${changing.length} methods found`);
  for (const { route, method, own, text } of changing) {
    if (STRANGERS.has(route)) assert.equal(method, "POST", `${route} ${method}`);
    else if (OWN_SECRET[route]) assert.match(text, OWN_SECRET[route], route);
    else assert.match(own, GUARD, `${route} ${method}`);
  }
  const names = new Set(changing.map((c) => c.route));
  for (const route of [...STRANGERS, ...Object.keys(OWN_SECRET)]) assert.ok(names.has(route), `${route} is listed but does not exist`);
});

test("routes for strangers read no body without a ceiling and take no files", () => {
  for (const { route, param, text } of changing) {
    if (STRANGERS.has(route)) assert.doesNotMatch(text, new RegExp(`\\b(${param}|req|request)\\s*\\.\\s*(clone|body|json|text|formData|blob|arrayBuffer|bytes)\\b`), route);
  }
});

test("a limit counts the address our proxy saw, not one the caller wrote", () => {
  const from = (chain?: string) => clientIp(new Request("https://opsolid.de/", chain ? { headers: { "x-forwarded-for": chain, "x-real-ip": "198.51.100.1" } } : {}));
  assert.equal(from("198.51.100.7, 203.0.113.9"), "203.0.113.9");
  assert.equal(from("203.0.113.9"), "203.0.113.9");
  assert.equal(from("anything"), "unknown");
  assert.equal(from(), "unknown");
});

test("a request is refused when it is larger than allowed or does not say how large it is", async () => {
  const sized = (length?: string) => new Request("https://opsolid.de/", { method: "POST", body: "x", headers: length === undefined ? {} : { "content-length": length } });
  assert.equal(uploadTooLarge(sized("1000"), 5000), false);
  for (const length of ["9999999", "0", "-1", "abc", undefined]) assert.equal(uploadTooLarge(sized(length), 5000), true, String(length));
  assert.equal(await smallText(new Request("https://opsolid.de/", { method: "POST", body: "12345" }), 5), "12345");
  assert.equal(await smallText(new Request("https://opsolid.de/", { method: "POST", body: "123456" }), 5), null);
});

test("the sample cards answer like a card that does not exist, in every spelling", async () => {
  assert.equal(new Set(samples).size, 16);
  const { getPathMatch } = createRequire(import.meta.url)("next/dist/shared/lib/router/utils/path-match");
  const config = unwrap<{ rewrites: () => Promise<{ beforeFiles: { source: string; destination: string }[] }> }>(await import("../../next.config.mjs"));
  const rules = (await config.rewrites()).beforeFiles.map((r) => ({ ...r, match: getPathMatch(r.source, { removeUnnamedParams: true, strict: true }) }));
  const hit = (p: string) => rules.find((r) => r.match(p))?.destination ?? null;
  for (const base of ["/c", "/api/cards", "/api/qr", "/api/v1/public/cards"]) {
    for (const name of samples.flatMap((s) => [s, s.toUpperCase(), s.replace("-", "%2D"), `%${s.charCodeAt(0).toString(16)}${s.slice(1)}`])) {
      for (const rest of ["", "/og.png", "/wallet/apple"]) assert.equal(hit(`${base}/${name}${rest}`), `${base}/-/:rest*`, `${base}/${name}${rest}`);
    }
    for (const other of ["clara-weber", "steve-jobs-2", "my-steve-jobs", "-"]) assert.equal(hit(`${base}/${other}`), null, other);
  }
});

test("a sample card is not there for any other way to a card either", () => {
  const card = (slug: string) => ({ slug, status: "PUBLISHED", visibility: "public", cardData: {} });
  for (const slug of samples) {
    assert.equal(canPublishCardPreview(card(slug)), false, slug);
    assert.equal(publicCardContentAccess(card(slug)), "not_found", slug);
  }
  assert.equal(canPublishCardPreview(card("clara-weber")), true);
  assert.equal(publicCardContentAccess(card("clara-weber")), "allowed");
  for (const file of ["c/[slug]/page.tsx", "l/[code]/route.ts", "api/account/saved-cards/route.ts", "api/v1/share-events/route.ts"]) {
    assert.match(source.find((s) => s.file === `src/app/${file}`)!.text, /\bisRetiredSample\(/, file);
  }
});

const UPLOAD = "/api/uploads/cards/0123456789abcdef/photo-1767190000000.png";

const LOCK = "$argon2id$synthetic";
const PERSON = { name: "Lena Hofmann", email: "lena@example.com", phone: "+49 30 1234567", company: "Hofmann Studio", title: "Architect" };
const row = (slug: string, patch: Record<string, unknown> = {}) => ({
  id: `id-${slug}`, slug, status: "PUBLISHED", visibility: "public", cardData: PERSON as Record<string, unknown>, contactName: PERSON.name, contactEmail: PERSON.email, locale: "en",
  editToken: `token-${slug}`, userId: null as string | null, user: null, feedbackEnabled: true, photoPath: UPLOAD, industry: "design", city: "Berlin", country: "DE", slugHistory: [] as string[], createdAt: new Date(0), updatedAt: new Date(0), ...patch,
});
const open = row("open-card");
const own = row("own-card", { userId: "reader", contactName: "Maya Fischer", contactEmail: "maya@example.com", cardData: { name: "Maya Fischer" } });
const locked = row("locked-card", { cardData: { ...PERSON, password: LOCK } });
const secret = row("private-card", { visibility: "private", userId: "other-user", customDomain: "private.example.com", customDomainVerified: true });
const hidden = [secret, locked, row("draft-card", { status: "PREVIEW_READY" }), row(samples[0])];
const unlisted = row("unlisted-card", { visibility: "unlisted" });
const earlier = row("earlier-card", { slugHistory: ["earlier-name", "shared-name"] });
const unclaimed = row("unclaimed-card", { contactEmail: " Maya@Example.com" });
const moved = row("moved-card", { slugHistory: ["former-name", "shared-name"], userId: "other-user", customDomain: "card.example.com", customDomainVerified: true });

process.env.JWT_SECRET ??= "synthetic-secret-of-this-test-file-0123456789"; // signs the sessions and the unlock cookie below

/** Stands in for the database: these cards, one other card in every list, and only the fields that a route asks for. */
const store = { other: open, written: [] as string[], saved: [] as Record<string, any>[], role: "USER", confirmed: new Date(0) as Date | null, target: null as string | null, phone: "+49 (30) 123-45" };
/** The few conditions that the routes below ask for. */
const fits = (card: any, where: any): boolean => Object.entries<any>(where).every(([key, rule]) => {
  if (key === "OR") return rule.some((one: any) => fits(card, one));
  if (rule === null || typeof rule !== "object") return rule === undefined || card[key] === rule;
  return "not" in rule ? card[key] !== null && card[key] !== rule.not : "has" in rule ? (card[key] ?? []).includes(rule.has) : true;
});
const shape = (value: any, args: any): any => {
  if (value === null || value === undefined || !(args?.select || args?.include)) return value;
  if (Array.isArray(value)) return value.map((v) => shape(v, args));
  const asked = Object.entries(args.select ?? args.include).filter(([, rule]) => rule);
  return { ...(args.select ? {} : value), ...Object.fromEntries(asked.map(([key, rule]) => [key, shape(value[key], rule)])) };
};
const rowOf = (model: string) => {
  const link = { id: "link0001", ownerCardId: own.id, visitorCardId: store.other.id, ownerCard: own, visitorCard: store.other, status: "new", tags: [], priority: 0, createdAt: new Date(0) };
  const rows: Record<string, unknown> = {
    cardConnection: link, savedCard: { id: "saved1", tags: [], cardOrder: store.other },
    cardLead: { name: "=1+1", email: "@SUM(A1)", phone: store.phone, company: "+A1", meetingContext: "Messe;=1+1", message: "- first\n- second", tags: [], status: "new", priority: 0, createdAt: new Date(0) },
    cardAction: { id: "action1", type: "request_quote", status: "pending", createdAt: new Date(0), senderCardId: store.other.id, receiverCardId: own.id, senderCard: store.other, receiverCard: own },
    cardAlbumPhoto: { id: "photo1", photoPath: UPLOAD, connectionId: link.id, connection: link, approvedAt: null },
  };
  return rows[model];
};
const answer = async (model: string, method: string, args: any) => {
  if (model === "user") return { id: "reader", email: "maya@example.com", emailVerifiedAt: store.confirmed, role: store.role };
  if (model === "cardOrder") {
    if (method === "update") store.saved.push(args.data), store.written.push("cardOrder.update");
    const found = [open, own, unlisted, moved, earlier, unclaimed, ...hidden].filter((c) => fits(c, args.where));
    return shape(method === "findMany" ? found : found[0] ?? null, args);
  }
  if (model === "event") return shape({ id: "event1", slug: "messe", isActive: true, startAt: new Date(), endAt: new Date(), attendees: [open, unlisted, ...hidden].map((card) => ({ card })) }, args);
  if (model === "cardLink" && !args.where.orderId) return shape({ id: "link1", active: true, destinationUrl: store.target, orderId: store.other.id, order: store.other }, args);
  if (model === "cardLink") return args.where.code === "fair-26" && args.where.orderId === open.id ? shape({ source: "qr", campaign: null, medium: null, eventName: "Messe Berlin" }, args) : null;
  if (method === "count") return 1;
  if (method === "groupBy") return [];
  if (method === "findMany") return rowOf(model) ? shape([rowOf(model)], args) : [];
  if (method.startsWith("find")) return args.where.id && rowOf(model) ? shape(rowOf(model), args) : null;
  store.written.push(`${model}.${method}`);
  return { id: "new", createdAt: new Date(0), updatedAt: new Date(0), ...args.create, ...args.data };
};
const database: unknown = (globalThis as { prisma?: unknown }).prisma = new Proxy({}, { get: (_, model: string) => model === "$transaction"
  ? (all: Promise<unknown>[] | ((db: unknown) => unknown)) => typeof all === "function" ? all(database) : Promise.all(all)
  : new Proxy({}, { get: (__, method: string) => (args: unknown) => answer(model, method, args) }) });
let caller = 0;
async function ask(route: string, method: string, params: Record<string, string>, { body, cookie, token, query = "" }: { body?: unknown; cookie?: string; token?: string; query?: string } = {}) {
  const handlers = unwrap<Record<string, (req: Request, at: { params: Record<string, string> }) => Promise<Response>>>(await import(`../../src/app/api/${route}/route.ts`));
  const headers = { "x-forwarded-for": `203.0.113.${++caller % 250}`, ...(cookie ? { cookie } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const res = await handlers[method](new NextRequest(`${SITE}/api/x${query}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }), { params });
  return { status: res.status, text: await res.text(), to: res.headers.get("location") };
}

test("a card that nobody can open answers like one that does not exist", async (t) => {
  t.mock.method(console, "log", () => {}); // without a mail service, mails are printed
  const token = await signAccessToken("reader");
  const lead = { name: "Ben Carter", email: "ben@example.com", consent: true };
  const ratings = Object.fromEntries(["design", "readability", "photo", "cta", "mobile", "trust", "content"].map((k) => [k, 5]));
  const calls = (slug: string): [string, Promise<{ status: number; text: string }>][] => [
    ["message", ask("cards/[slug]/lead", "POST", { slug }, { body: lead })],
    ["exchange with it", ask("cards/[slug]/exchange", "POST", { slug }, { body: { visitorSlug: "open-card" } })],
    ["exchange as it", ask("cards/[slug]/exchange", "POST", { slug: "open-card" }, { body: { visitorSlug: slug } })],
    ["tip", ask("cards/[slug]/tip", "POST", { slug }, { body: {} })],
    ["ratings", ask("cards/[slug]/feedback", "GET", { slug })],
    ["rate", ask("cards/[slug]/feedback", "POST", { slug }, { token, body: { ratings } })],
    ["save", ask("cards/[slug]/save", "POST", { slug }, { token })],
    ["request", ask("cards/[slug]/actions", "POST", { slug }, { token, body: { type: "request_contact", senderSlug: "own-card" } })],
    ["album", ask("cards/[slug]/album", "GET", { slug })],
    ["album, waiting", ask("cards/[slug]/album/pending", "GET", { slug })],
    ["album, one", ask("cards/[slug]/album/[id]", "DELETE", { slug, id: "photo1" })],
    ["public JSON", ask("v1/public/cards/[slug]", "GET", { slug })],
  ];
  for (const card of hidden) {
    const none = await Promise.all(calls("nobody").map(([, reply]) => reply));
    for (const [i, [what, reply]] of calls(card.slug).entries()) {
      const given = await reply;
      // its page shows a lock, so this one may say so as well; it says nothing else
      if (card === locked && what === "public JSON") assert.equal(given.text, '{"error":{"code":"password_required","message":"Card is password protected."}}');
      else assert.deepEqual(given, none[i], `${what}: ${card.slug}`);
    }
  }
  assert.deepEqual(store.written, []);

  const answers = Object.fromEntries(await Promise.all(calls("open-card").map(async ([what, reply]) => [what, (await reply).status])));
  assert.deepEqual(answers, { message: 200, "exchange with it": 400, "exchange as it": 400, tip: 404, ratings: 200, rate: 201, save: 200, request: 201, album: 200, "album, waiting": 404, "album, one": 404, "public JSON": 200 });
  const cookie = `${unlockCookieName("locked-card")}=${signUnlockCookie("locked-card", LOCK)}`;
  assert.equal((await ask("cards/[slug]/lead", "POST", { slug: "locked-card" }, { cookie, body: lead })).status, 200, "unlocked: message");
  assert.equal((await ask("cards/[slug]/exchange", "POST", { slug: "locked-card" }, { cookie, body: { visitorSlug: "open-card" } })).status, 200, "unlocked: exchange");
  assert.equal((await ask("cards/[slug]/exchange", "POST", { slug: "open-card" }, { cookie, body: { visitorSlug: "locked-card" } })).status, 404, "unlocked here does not make it one's own");
});

test("lists of other people's cards name a card that nobody can open by its short name only", async () => {
  const token = await signAccessToken("reader");
  const lists: [string, string, Record<string, string>, { token?: string; query?: string }][] = [
    ["contact list", "card/edit/[orderId]/crm", { orderId: own.id }, { query: `?t=${own.editToken}` }],
    ["exported list", "card/edit/[orderId]/crm/export", { orderId: own.id }, { query: `?t=${own.editToken}` }],
    ["saved cards", "account/saved-cards", {}, { token }],
    ["messages", "v1/connections/[id]/messages", { id: "link0001" }, { token }],
    ["requests", "account/inbox", {}, { token }],
    ["album", "cards/[slug]/album", { slug: "own-card" }, {}],
  ];
  const told = (text: string) => [...Object.values(PERSON), UPLOAD, "Berlin"].filter((v) => text.includes(v) && !text.includes(`"photoPath":"${SITE}${v}`));
  for (const [what, route, params, how] of lists) {
    store.other = open;
    const shown = await ask(route, "GET", params, how);
    assert.equal(shown.status, 200, what);
    assert.ok(told(shown.text).includes(PERSON.name), `${what}: an open card is shown`);
    for (const card of hidden) {
      store.other = card;
      const { status, text } = await ask(route, "GET", params, how);
      assert.equal(status, 200, what);
      assert.deepEqual(told(text).filter((v) => !(what === "album" && v === UPLOAD)), [], `${what}: ${card.slug}`);
    }
  }
  store.other = locked;
  const search = await ask("card/edit/[orderId]/crm", "GET", { orderId: own.id }, { query: `?t=${own.editToken}&search=${encodeURIComponent(PERSON.company)}` });
  assert.deepEqual(JSON.parse(search.text).connections, [], "the search does not tell either");
});

test("the exported list opens as text, whatever a visitor has typed", async () => {
  const list = async () => (await ask("card/edit/[orderId]/crm/export", "GET", { orderId: own.id }, { query: `?t=${own.editToken}` })).text;
  const text = await list();
  assert.ok(text.includes(`"'=1+1","'@SUM(A1)","+49 (30) 123-45","'+A1"`), text.split("\n")[1]);
  assert.ok(text.includes(`"Messe;'=1+1"`), "also where a program starts a new cell at a semicolon");
  assert.ok(text.includes(`"'- first\n'- second"`), "and at a line break");
  for (const [typed, written] of [["  +49 30/12.3-4", "  +49 30/12.3-4"], ["+1\n-(", "'+1\n'-("], ["+1\t-(", "'+1\t'-("]]) {
    store.phone = typed;
    assert.ok((await list()).includes(`"'@SUM(A1)","${written}","'+A1"`), JSON.stringify(typed));
  }
});

test("an owner gets every message, but no more than 20 mails an hour about them, and the last one says so", async (t) => {
  const mails: { htmlContent: string; textContent: string }[] = [];
  t.mock.method(globalThis, "fetch", async (_: string, { body }: RequestInit) => { mails.push(JSON.parse(String(body))); return Response.json({ messageId: "x" }); });
  process.env.BREVO_API_KEY = "synthetic";
  t.after(() => { delete process.env.BREVO_API_KEY; });
  store.written = [];
  const send = () => ask("cards/[slug]/lead", "POST", { slug: "open-card" }, { body: { name: "Ben Carter", consent: true } });
  for (let i = 0; i < 30; i++) assert.equal((await send()).status, 200);
  await new Promise((done) => setImmediate(done));
  assert.equal(store.written.filter((w) => w === "cardLead.create").length, 30);
  assert.equal(mails.length, 19, "the test above has sent the first of the 20");
  const notice = "This is email number 20 about a message within an hour.";
  assert.deepEqual(mails.map((mail) => [mail.htmlContent, mail.textContent].filter((part) => part.includes(notice)).length), [...Array(18).fill(0), 2]);
  for (const part of [mails[0].htmlContent, mails[0].textContent]) {
    assert.ok(part.includes(`/en/card/edit/${open.id}`), "leads to the messages");
    assert.ok(!part.includes(open.editToken), "an answer to the visitor quotes this mail");
  }
});

test("whoever adds rows for a card or an account does so within a limit", () => {
  const rows = source.filter(({ file, text }) => /^src\/app\/api\/(account|auth|card|cards|contact|opso|qr|uploads|v1)\//.test(file) && /\.(create|createMany|upsert)\(/.test(text));
  assert.ok(rows.length > 10, `${rows.length} routes found`);
  const free = rows.filter(({ text }) => !/\b(hitWindow|rateLimit|uploadRefusal)\(/.test(text)).map(({ file }) => file.slice("src/app/api/".length, -"/route.ts".length));
  assert.deepEqual(free.sort(), ["account/inbox", "cards/[slug]/feedback", "cards/[slug]/save"], "one row for each pair of them, by a unique key");
});

test("checking a password costs the same, whatever is stored as one", async () => {
  const { hashPassword, verifyPassword } = unwrap<typeof import("../../src/lib/auth/password.ts")>(await import("../../src/lib/auth/password.ts"));
  const ours = await hashPassword("right horse");
  assert.deepEqual([await verifyPassword("right horse", ours), await verifyPassword("wrong horse", ours)], [true, false]);
  const salt = ours.split("$")[4];
  const other = (N: number, r: number, p: number) => ["scrypt", N, r, p, salt, scryptSync("right horse", Buffer.from(salt, "base64"), 32, { N, r, p }).toString("base64")].join("$");
  for (const stored of [other(1024, 8, 1), other(1024, 1, 1), other(1024, 8, 2), "right horse", LOCK, ours.slice(0, -44), ours.slice(0, -69)]) {
    assert.equal(await verifyPassword("right horse", stored), false, stored);
  }
});

test("saving a card keeps its password as it is, tells its owner once a day, and has a limit", async (t) => {
  const mails: string[] = [];
  t.mock.method(globalThis, "fetch", async (_: string, { body }: RequestInit) => { mails.push(JSON.parse(String(body)).to[0].email); return Response.json({ messageId: "x" }); });
  process.env.BREVO_API_KEY = "synthetic";
  t.after(() => { delete process.env.BREVO_API_KEY; });
  const save = async (card: typeof open, how = {}) => (await ask("card/edit/[orderId]", "PATCH", { orderId: card.id }, { query: `?t=${card.editToken}`, body: { cardData: { ...PERSON, ...how } } })).status;
  store.saved = [];
  for (const card of [open, locked]) assert.equal(await save(card, { password: "typed in" }), 200);
  assert.deepEqual(store.saved.map(({ cardData }) => cardData.password), [undefined, LOCK]);

  mails.length = 0;
  let saves = 0;
  while (saves < 200 && (await save(earlier)) === 200) saves++;
  await new Promise((done) => setImmediate(done));
  assert.deepEqual([saves, await save(earlier), mails.length], [120, 429, 1]);
  assert.match((await ask("card/edit/[orderId]", "PATCH", { orderId: earlier.id }, { query: `?t=${earlier.editToken}`, body: {} })).text, /"rate_limited"/, "the editor says it in the language of the page");
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 25 * 60 * 60 * 1000);
  assert.equal(await save(earlier), 200);
  await new Promise((done) => setImmediate(done));
  assert.equal(mails.length, 2, "the day after");
  for (const card of [open, locked, unlisted, moved, secret]) assert.equal(await save(card), 200);
  await new Promise((done) => setImmediate(done));
  assert.equal(mails.length, 6, "five cards of one address");
});

test("a card that is unpaid, cancelled or refunded stays as it is, and its owner publishes none", async (t) => {
  t.mock.method(console, "log", () => {}); // without a mail service, mails are printed
  t.after(() => { own.status = "PUBLISHED"; });
  const token = await signAccessToken("reader");
  const tried = async (status: string) => {
    own.status = status;
    store.written = [];
    const json = [];
    for (const body of [{ status: "PUBLISHED" }, { slug: "new-name" }, { cardData: PERSON }]) json.push((await ask("v1/cards/[id]", "PATCH", { id: own.id }, { token, body })).status);
    const link = (await ask("card/edit/[orderId]", "PATCH", { orderId: own.id }, { query: `?t=${own.editToken}`, body: { cardData: PERSON } })).status;
    const ratings = (await ask("card/edit/[orderId]/feedback", "PATCH", { orderId: own.id }, { query: `?t=${own.editToken}`, body: { feedbackEnabled: true } })).status;
    return [...json, link, ratings, store.written.filter((w) => w === "cardOrder.update").length];
  };
  for (const closed of ["PENDING_PAYMENT", "CANCELLED", "REFUNDED"]) assert.deepEqual(await tried(closed), [409, 409, 409, 409, 409, 0], closed);
  assert.deepEqual(await tried("AWAITING_DESIGN"), [409, 409, 200, 200, 200, 3]);
  assert.deepEqual(await tried("PUBLISHED"), [200, 200, 200, 200, 200, 5]);

  const removed = async (status: string) => {
    own.status = status;
    store.saved = [];
    const answers = [await ask("v1/cards/[id]", "DELETE", { id: own.id }, { token }), await ask("account/cards/[id]/delete", "POST", { id: own.id }, { token })];
    return [...answers.map((answer) => answer.status), ...store.saved.map((saved) => saved.status)];
  };
  assert.deepEqual([await removed("PENDING_PAYMENT"), await removed("REFUNDED")], [[200, 200, "CANCELLED", "CANCELLED"], [200, 200]], "a refund stays a refund");
});

test("a card without an account goes offline for the confirmed owner of its address only", async (t) => {
  t.after(() => { store.confirmed = new Date(0); });
  const token = await signAccessToken("reader");
  const remove = async (card: typeof open) => (await ask("account/cards/[id]/delete", "POST", { id: card.id }, { token })).status;
  store.saved = [];
  store.confirmed = null;
  assert.deepEqual([await remove(unclaimed), await remove(open), await remove(moved)], [403, 403, 403]);
  assert.deepEqual(store.saved, []);
  assert.equal(await remove(own), 200, "one's own in any case");
  store.confirmed = new Date(0);
  assert.deepEqual([await remove(unclaimed), await remove(open), await remove(moved)], [200, 403, 403]);
  assert.deepEqual(store.saved, [{ status: "CANCELLED" }, { status: "CANCELLED" }]);
});

test("equal requests at the same moment count as one, and limits are per account and per card", async () => {
  const token = await signAccessToken("reader");
  const request = async (slug: string) => (await ask("cards/[slug]/actions", "POST", { slug }, { token, body: { type: "request_quote", senderSlug: "own-card" } })).status;
  assert.deepEqual((await Promise.all([1, 2, 3].map(() => request("unlisted-card")))).sort(), [201, 409, 409]);
  let asked = 0;
  while (asked < 40 && (await request("open-card")) !== 429) asked++;
  assert.ok(asked > 0 && asked < 30, String(asked));
  // every call comes from another address
  let links = 0;
  while (links < 40 && (await ask("card/manage/[orderId]/links", "POST", { orderId: own.id }, { query: `?t=${own.editToken}`, body: {} })).status !== 429) links++;
  assert.equal(links, 30);
});

test("a picture of a card is drawn once and kept for a while, one at a time, and a crowd has to come back later", async (t) => {
  const { drawnOnce } = unwrap<typeof import("../../src/lib/cards/drawn-once.ts")>(await import("../../src/lib/cards/drawn-once.ts"));
  const from = (visitor: number) => new Request(SITE, { headers: { "x-forwarded-for": `198.51.100.${visitor}` } });
  const times: [number, number][] = [];
  const draw = (ms: number, size = 1) => async () => {
    const start = performance.now();
    await new Promise((done) => setTimeout(done, ms));
    times.push([start, performance.now()]);
    return new Response(new Uint8Array(size).fill(times.length), { headers: { "content-type": "image/test" } });
  };
  const shown = async (visitor: number, shows: unknown[], ms = 0, size = 1) => {
    const res = await drawnOnce(from(visitor), shows, draw(ms, size));
    return res.status === 200 ? new Uint8Array(await res.arrayBuffer())[0] : res.status;
  };
  assert.deepEqual(new Set(await Promise.all(Array.from({ length: 30 }, () => shown(1, ["a", new Date(0)], 20)))), new Set([1]), "asked for together");
  assert.deepEqual([await shown(1, ["a", new Date(0)]), await shown(1, ["a", new Date(1)]), await shown(1, ["b", new Date(0)])], [1, 2, 3], "again, changed, another");
  assert.equal((await drawnOnce(from(1), ["a", new Date(0)], draw(0))).headers.get("content-type"), "image/test");

  await assert.rejects(drawnOnce(from(1), ["c"], async () => { throw new Error("no"); }));
  assert.equal(await shown(1, ["c"]), 503, "one that failed is left alone for a while");
  const failed = Date.now();
  const clock = t.mock.method(Date, "now", () => failed + 121 * 1000);
  assert.equal(await shown(1, ["c"]), 4, "and tried again after that");
  clock.mock.restore();

  await new Promise((done) => setTimeout(done, 50));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hanging = assert.rejects(drawnOnce(from(1), ["g"], () => new Promise(() => {})), /too long/);
  const after = drawnOnce(from(1), ["h"], async () => new Response("drawn"));
  for (const ms of [10_000, 1_000]) {
    await new Promise(setImmediate);
    t.mock.timers.tick(ms);
  }
  await hanging;
  assert.equal(await (await after).text(), "drawn", "one that hangs holds nobody up for ever");
  t.mock.timers.tick(1_000);
  t.mock.timers.reset();

  times.length = 0;
  await Promise.all([shown(1, ["d"], 30), shown(1, ["e"], 30), shown(1, ["f"], 1)]);
  const [first, second, third] = times;
  for (const [before, after] of [[first, second], [second, third]]) assert.ok(after[0] - before[1] > 25, `as long a rest as the drawing took: ${after[0] - before[1]}`);

  const crowd = await Promise.all(Array.from({ length: 60 }, (_, i) => shown(100 + i, ["crowd", i])));
  assert.deepEqual([crowd.filter((n) => n === 503).length, await shown(2, ["crowd", 0])], [20, crowd[0]]);
  const greedy = await Promise.all(Array.from({ length: 10 }, (_, i) => shown(2, ["greedy", i])));
  assert.equal(greedy.filter((n) => n === 503).length, 4, "six at a time for each visitor");
  let drawn = 0;
  while (drawn < 400 && (await shown(3, ["many", drawn])) !== 503) drawn++;
  assert.deepEqual([drawn, await shown(3, ["many", 299]) !== 503, await shown(4, ["other"]) !== 503], [300, true, true], "a limit for each visitor, for new pictures only");

  times.length = 0;
  await shown(5, ["many", 299]);
  await shown(5, ["many", 50]);
  assert.equal(times.length, 1, "the newest 200 are kept");
  for (const i of [0, 1, 2]) await shown(5, ["large", i], 0, 15 * 1024 * 1024);
  times.length = 0;
  for (const i of [2, 1]) await shown(5, ["large", i]);
  assert.equal(times.length, 0);
  await shown(5, ["large", 0]);
  assert.equal(times.length, 1, "and 40 MB at most");
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 11 * 60 * 1000);
  await shown(5, ["large", 0]);
  assert.equal(times.length, 2, "not for ever");
});

test("every route that draws a card keeps the picture, and gives it out while the card is open only", async (t) => {
  const drawing = source.filter(({ file, text }) => /^src\/app\/(?!dev\/)/.test(file) && /\b(ImageResponse|renderQr)\(/.test(text));
  assert.deepEqual(drawing.map(({ file }) => path.basename(path.dirname(file))).sort(), ["[slug]", "og.png", "story.png", "wa.png"]);
  for (const { file, text } of drawing) assert.match(text, /!canPublishCardPreview\(order\)[\s\S]*return (await )?drawnOnce\(req, \["[\w.]+", order\.id, order\.updatedAt\b/, file);
  t.after(() => { unlisted.visibility = "unlisted"; });
  const qr = (query = "") => ask("qr/[slug]", "GET", { slug: "unlisted-card" }, { query });
  const asked = ["", "?code=fair-2026", "?size=300", "?primary=225588", "?format=svg"];
  const codes = await Promise.all(asked.map(async (query) => (await qr(query)).text));
  assert.equal(new Set(codes).size, asked.length, "each asked for gets its own");
  assert.equal((await qr("?style=made-up")).text, codes[0]);
  unlisted.visibility = "private";
  assert.equal((await qr()).status, 404);
});

test("the name of a sample card is not given away again", async () => {
  const { validateManualSlug } = unwrap<typeof import("../../src/lib/slug.ts")>(await import("../../src/lib/slug.ts"));
  assert.deepEqual(validateManualSlug(samples[0]), { ok: false, reason: "reserved" });
  assert.deepEqual(validateManualSlug("lena-hofmann"), { ok: true, slug: "lena-hofmann" });
});

test("messages go to 360dialog only; another stored address is an error, not a silent change", async (t) => {
  const { sendText } = unwrap<typeof import("../../src/lib/inbox/channels/whatsapp/client.ts")>(await import("../../src/lib/inbox/channels/whatsapp/client.ts"));
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => { asked.push(url); return Response.json({ messages: [] }); });
  const send = (baseUrl?: string) => sendText({ apiKey: "k", phoneNumberId: "1", baseUrl }, "2", "x");
  for (const ok of [undefined, "https://waba-sandbox.360dialog.io/v1", "https://waba-v2.360dialog.io/"]) await send(ok);
  assert.deepEqual(asked, ["https://waba-v2.360dialog.io/messages", "https://waba-sandbox.360dialog.io/v1/messages", "https://waba-v2.360dialog.io/messages"]);
  for (const no of ["https://example.com", "https://360dialog.io.example.com", "http://waba-v2.360dialog.io", "https://waba-v2.360dialog.io/v1/../../x", "https://a@b.360dialog.io"]) await assert.rejects(send(no), /not one of 360dialog/, no);
  assert.equal(asked.length, 3);
});

test("a visitor receives nothing that only the server needs, and no part that is switched off", () => {
  const form = { enabled: true, fields: [{ key: "name", label: "Name", required: true }], submitLabel: "Send" };
  const off = { statusBanner: { enabled: false, text: "x" }, contactForm: { ...form, enabled: false }, tipJar: { enabled: false, label: "x" }, spotlight: { enabled: false, body: "x" } };
  assert.deepEqual(cardDataForVisitors({ ...PERSON, ...off, password: LOCK, designNotes: "x", hideLocation: true, location: "Berlin" }), { ...PERSON, hideLocation: true });
  const on = { statusBanner: { enabled: true, text: "x" }, tipJar: { enabled: true, label: "x" }, spotlight: { body: "x" }, location: "Berlin" };
  const data = { ...PERSON, ...on, contactForm: { ...form, esps: { mailchimp: { listId: "a", audienceId: "b", apiKey: "key" }, webhook: { url: "https://example.com/hook" } } } };
  assert.deepEqual(cardDataForVisitors(data), { ...PERSON, ...on, contactForm: form });
  assert.ok(data.contactForm.esps.mailchimp.apiKey, "the card itself keeps them");
  // the two ways to a visitor's browser: the page, and the public JSON
  assert.match(source.find((s) => s.file === "src/app/c/[slug]/page.tsx")!.text, /return <LockScreen[\s\S]*parsed\.data = cardDataForVisitors\(parsed\.data\);[\s\S]*<UniversalBlocks/);
  assert.match(source.find((s) => s.file === "src/lib/api/v1/card-mapping.ts")!.text, /const data = cardDataForVisitors\(cardData\);/);
});

test("every field of a card is known to be for visitors, or is held back", async () => {
  const { CardDataInput } = unwrap<typeof import("../../src/lib/validation.ts")>(await import("../../src/lib/validation.ts"));
  const forVisitors = `name title position company email phone whatsapp website address bio stats tagline location hideLocation coverImage bookingUrl brochureUrl
    impressumUrl privacyUrl videoUrl videoPath videoPlacement socials services gallery faqs testimonials customButtons sectorKey photoPosition logoPosition customSections
    typographyPreset labels statusMessage statusBanner tags embeds contactForm tipJar spotlight`.split(/\s+/);
  const heldBack = ["password", "designNotes"];
  assert.deepEqual(Object.keys(CardDataInput.shape).sort(), [...forVisitors, ...heldBack].sort(), "a new field: who may read it?");
  assert.deepEqual(cardDataForVisitors(Object.fromEntries(heldBack.map((key) => [key, "x"]))), {});
});

test("a card links to web, mail and phone addresses only, and an address of another kind does not hide the card", async (t) => {
  t.mock.method(console, "log", () => {}); // without a mail service, mails are printed
  const { CardDataInput, CardDataSchema } = unwrap<typeof import("../../src/lib/validation.ts")>(await import("../../src/lib/validation.ts"));
  const { toApiCard } = unwrap<typeof import("../../src/lib/api/v1/card-mapping.ts")>(await import("../../src/lib/api/v1/card-mapping.ts"));
  const web = "https://www.youtube.com/watch?v=abcdefghijk";
  const other = "javascript://www.youtube.com/%0a1";
  const socials = Object.fromEntries(["linkedin", "instagram", "x", "tiktok", "youtube", "github", "facebook", "xing"].map((key) => [key, web]));
  const card: Record<string, any> = {
    ...PERSON, position: "x", whatsapp: "+49 30 123", website: web, address: "x", bio: "x", stats: [{ value: "x", label: "x" }], tagline: "x", location: "x", hideLocation: false,
    coverImage: UPLOAD, bookingUrl: web, brochureUrl: web, impressumUrl: web, privacyUrl: web, videoUrl: web, videoPath: UPLOAD, videoPlacement: "top", socials,
    services: [{ title: "x", description: "x", priceLabel: "x", href: web }], gallery: [{ src: UPLOAD, alt: "x" }], faqs: [{ q: "x", a: "x" }], testimonials: [{ author: "x", role: "x", quote: "x" }],
    customButtons: [{ label: "x", href: web, style: "primary" }], sectorKey: "craft", designNotes: "x", photoPosition: { x: 1, y: 1, scale: 1, fit: "cover" }, logoPosition: { x: 1, y: 1, scale: 1, fit: "cover" },
    customSections: [{ id: "x", title: "x", body: "x", mediaPath: UPLOAD, media: [{ src: UPLOAD, alt: "x" }] }], typographyPreset: "modern", labels: { contact: "x" },
    statusMessage: { text: "x", tone: "warm" }, statusBanner: { enabled: true, text: "x", tone: "info" }, tags: ["tech"], embeds: [{ kind: "youtube", url: web }],
    contactForm: { enabled: true, fields: [{ key: "name", label: "x", required: true }], submitLabel: "x", esps: { mailchimp: { listId: "x", audienceId: "x", apiKey: "x" }, mailerlite: { groupId: "x", apiKey: "x" }, webhook: { url: web } } },
    password: "x", tipJar: { enabled: true, label: "x", stripePriceId: "x" }, spotlight: { enabled: true, body: "x", linkUrl: web, linkLabel: "x", updatedAt: "x", placement: "top" },
  };
  assert.deepEqual(CardDataInput.parse(card), card);
  assert.deepEqual(CardDataSchema.parse(card), card, "nothing else changes");
  // the example above holds every field there is
  const inSchema = (type: any, at: string[] = []): string[] => {
    const { shape, element, innerType, out, valueType } = type._def;
    if (shape) return Object.entries(shape).flatMap(([key, inner]) => inSchema(inner, [...at, key]));
    const inner = element ?? innerType ?? out ?? valueType;
    return inner ? inSchema(inner, at) : [at.join(".")];
  };
  const inCard = (value: unknown, at: string[] = []): string[][] => (value && typeof value === "object" ? Object.entries(value).flatMap(([key, inner]) => inCard(inner, [...at, key])) : [at]);
  const name = (at: string[]) => at.filter((key) => !/^\d+$/.test(key)).join(".").replace("labels.contact", "labels");
  assert.deepEqual([...new Set(inCard(card).map(name))].sort(), [...new Set(inSchema(CardDataInput))].sort());

  const kinds: Record<string, string[]> = { address: [], text: [], refused: [] };
  for (const at of inCard(card)) {
    const copy = structuredClone(card);
    const last = at.slice(0, -1).reduce((value, key) => value[key], copy);
    if (typeof last[at.at(-1)!] !== "string") continue;
    last[at.at(-1)!] = other;
    const stored = CardDataSchema.safeParse(copy);
    const kind = !stored.success ? "refused" : JSON.stringify(stored.data).includes(other) ? "text" : "address";
    kinds[kind].push(name(at));
    assert.equal(CardDataInput.safeParse(copy).success, kind === "text", `saving ${at}`);
    if (kind !== "address") continue;
    for (const shown of [cardDataForVisitors(copy), toApiCard({ cardData: copy, createdAt: new Date(0), updatedAt: new Date(0) } as never)]) assert.ok(!JSON.stringify(shown).includes(other), `showing ${at}`);
  }
  assert.deepEqual(kinds.address, [
    "website", "coverImage", "bookingUrl", "brochureUrl", "impressumUrl", "privacyUrl", "videoUrl", "videoPath", ...Object.keys(socials).map((key) => `socials.${key}`), "services.href", "gallery.src",
    "customButtons.href", "customSections.mediaPath", "customSections.media.src", "embeds.url", "contactForm.esps.webhook.url", "spotlight.linkUrl",
  ]);
  assert.deepEqual(kinds.refused, [
    "email", "phone", "whatsapp", "stats.value", "videoPlacement", "customButtons.style", "sectorKey", "photoPosition.fit", "logoPosition.fit", "typographyPreset", "statusMessage.tone", "statusBanner.tone", "tags",
    "embeds.kind", "contactForm.fields.key", "spotlight.placement",
  ]);

  for (const [typed, kept] of [["studio-nord.de", "https://studio-nord.de"], ["mailto:info@studio-nord.de", "mailto:info@studio-nord.de"], ["tel:+4930123", "tel:+4930123"],
    ["sms:+4930123", "sms:+4930123"], ["whatsapp://send?phone=4930123", "whatsapp://send?phone=4930123"], ["https:studio-nord.de", "https://studio-nord.de"], ["http:/studio-nord.de/a", "http://studio-nord.de/a"]]) assert.equal(CardDataInput.parse({ ...PERSON, website: typed }).website, kept);
  for (const typed of ["JAVASCRIPT:1", " java\nscript:1", "data:text/html,x", "vbscript:1", "blob:https://opsolid.de/x", "file:///x"]) {
    assert.equal(CardDataInput.safeParse({ ...PERSON, website: typed }).success, false, typed);
    assert.deepEqual(CardDataSchema.parse({ ...PERSON, website: typed, customButtons: [{ label: "x", href: typed }] }), { ...PERSON, customButtons: [] }, typed);
  }

  // both ways an owner saves tell about it, and save nothing
  store.written = [];
  const token = await signAccessToken("reader");
  for (const [website, status] of [["javascript:1", 400], ["studio-nord.de", 200]] as const) {
    const body = { cardData: { ...PERSON, website } };
    assert.equal((await ask("card/edit/[orderId]", "PATCH", { orderId: own.id }, { query: `?t=${own.editToken}`, body })).status, status, website);
    assert.equal((await ask("v1/cards/[id]", "PATCH", { id: own.id }, { token, body })).status, status, website);
    assert.equal(store.written.filter((w) => w === "cardOrder.update").length, status === 200 ? 2 : 0, website);
  }
});

test("an embedded calendar is the page of the calendar service", async (t) => {
  const react = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  (globalThis as { React?: unknown }).React = react.default;
  t.after(() => { delete (globalThis as { React?: unknown }).React; });
  const { EmbedsBlock } = unwrap<typeof import("../../src/components/cards/EmbedsBlock.tsx")>(await import("../../src/components/cards/EmbedsBlock.tsx"));
  const frames = (kind: string, url: string) => Array.from(renderToStaticMarkup(react.createElement(EmbedsBlock, { embeds: [{ kind, url }] })).matchAll(/(?:src|href)="([^"]*)"/g), (m) => m[1]);
  assert.deepEqual(frames("calendly", "https://calendly.com/maya/intro?month=1#top"), ["https://calendly.com/maya/intro?month=1"]);
  assert.deepEqual(frames("calendly", "http://calendly.com/maya"), ["https://calendly.com/maya"]);
  assert.deepEqual(frames("youtube", "https://www.youtube.com/@maya"), ["https://www.youtube.com/@maya"]);
  for (const [kind, host] of [["calendly", "calendly.com"], ["youtube", "www.youtube.com"], ["soundcloud", "soundcloud.com"], ["spotify", "open.spotify.com"], ["vimeo", "vimeo.com"]]) {
    assert.deepEqual(frames(kind, `javascript://${host}/@maya/%0a1`), [], kind);
    assert.deepEqual(frames(kind, "https://example.com/@maya"), [], kind);
  }
});

test("pages of the operator link to usable addresses of a card only", () => {
  assert.match(source.find((s) => s.file === "src/app/[locale]/dashboard/admin/page.tsx")!.text, /cardData: withUsableAddresses\(c\.cardData\)/);
  const order = source.find((s) => s.file === "src/app/admin/orders/[id]/page.tsx")!.text;
  for (const path of ["photoPath", "logoPath"]) assert.match(order, new RegExp(`order\\.${path} && isUsableAddress\\(order\\.${path}\\) \\?`));
  assert.match(order, /CardDataSchema\.safeParse\(order\.cardData\)/);
});

test("booking notices of one address do not hold up those of another", async (t) => {
  const { createCalWebhookHandler } = unwrap<typeof import("../../src/lib/cal-webhook.ts")>(await import("../../src/lib/cal-webhook.ts"));
  const told: string[] = [];
  const handler = createCalWebhookHandler({ secret: () => "s", notify: async ({ name }) => { told.push(name); } });
  const notice = (uid: string) => {
    const now = new Date().toISOString();
    return JSON.stringify({ triggerEvent: "BOOKING_CREATED", createdAt: now, payload: { uid, startTime: now, endTime: now, attendees: [PERSON].map(({ name, email }) => ({ name, email })) } });
  };
  const send = (from: string, body: BodyInit, signature: string) => handler(new Request(`${SITE}/api/webhooks/cal`, {
    method: "POST", body, duplex: "half", headers: { "content-type": "application/json", "x-cal-signature-256": signature, "x-forwarded-for": from },
  } as RequestInit));
  const signed = (from: string, uid: string) => { const body = notice(uid); return send(from, body, createHmac("sha256", "s").update(body).digest("hex")); };
  const ends: (() => void)[] = [];
  const slow = [1, 2, 3, 4].map(() => send("203.0.113.1", new ReadableStream({ start(c) { ends.push(() => c.close()); } }), "0".repeat(64)));
  assert.equal((await signed("203.0.113.1", "a")).status, 503);
  assert.equal((await signed("203.0.113.2", "b")).status, 200);
  ends.forEach((end) => end());
  assert.deepEqual((await Promise.all(slow)).map((res) => res.status), [401, 401, 401, 401]);
  assert.equal((await signed("203.0.113.1", "c")).status, 200, "and its own again afterwards");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const many = Array.from({ length: 200 }, (_, i) => send(`198.51.100.${i % 50}`, new ReadableStream({}), "0".repeat(64)));
  assert.equal((await signed("203.0.113.3", "d")).status, 503, "two hundred at once");
  t.mock.timers.tick(3_000);
  assert.deepEqual(new Set((await Promise.all(many)).map((res) => res.status)), new Set([408]), "for three seconds at most");
  assert.equal((await signed("203.0.113.3", "d")).status, 200);
  assert.equal(told.length, 3);
});

test("an event lists public cards only, in the public JSON too", async () => {
  const { status, text } = await ask("v1/events/[slug]", "GET", { slug: "messe" });
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(text).attendees.map((card: { slug: string }) => card.slug), ["open-card"]);
});

test("short links and domains lead to a card that can be opened, and do not name one that cannot", async () => {
  const leads = async (card: typeof open) => { store.other = card; return (await ask("../l/[code]", "GET", { code: "abc234" })).to; };
  assert.match(String(await leads(open)), /\/c\/open-card\?link=abc234$/);
  for (const card of [secret, hidden[2], hidden[3]]) assert.equal(await leads(card), `${SITE}/`, card.slug);
  store.target = "https://example.com/menu";
  assert.equal(await leads(secret), "https://example.com/menu?link=abc234", "a target of its own does not name the card");
  store.target = null;
  const at = async (host: string) => (await ask("domain-resolve/[host]", "GET", { host })).text;
  assert.deepEqual([await at("card.example.com"), await at("private.example.com")], ['{"slug":"moved-card"}', '{"error":"not_configured"}']);
});

test("a former short name stays with its card", async () => {
  const { isSlugAvailable, ensureUniqueSlug, formerSlugs } = unwrap<typeof import("../../src/lib/slug.ts")>(await import("../../src/lib/slug.ts"));
  assert.equal(await isSlugAvailable("free-name"), true);
  for (const taken of ["open-card", "moved-card", "former-name"]) assert.equal(await isSlugAvailable(taken), false, taken);
  const asks = (slug: string, userId: string | null, ...slugHistory: string[]) => isSlugAvailable(slug, { userId, slugHistory });
  assert.equal(await asks("former-name", "other-user", "former-name"), true, "its own card may go back to it");
  assert.equal(await asks("former-name", "other-user"), true, "another card of the same owner may have it");
  assert.equal(await asks("shared-name", null, "shared-name"), true, "two cards had it: each may go back while it is free");
  for (const userId of [null, "someone"]) assert.equal(await asks("former-name", userId), false, String(userId));
  assert.equal(await asks("earlier-name", "other-user"), false, "a card without an account keeps its name as well");
  assert.equal(await asks("open-card", "other-user", "open-card"), false);
  assert.equal(await ensureUniqueSlug("Former Name"), "former-name-2");
  assert.deepEqual(formerSlugs({ slug: "a", slugHistory: ["a", "b", "b"] }), ["b", "a"]);
  assert.deepEqual(formerSlugs({ slug: null, slugHistory: ["a"] }), ["a"]);
  assert.deepEqual(formerSlugs({ slug: "k", slugHistory: [..."abcdefghij"] }), [..."bcdefghijk"]);
  for (const file of ["card/edit/[orderId]", "v1/cards/[id]"]) {
    assert.match(source.find((s) => s.file === `src/app/api/${file}/route.ts`)!.text, /isSlugAvailable\(v\.slug, (order|existing)\)[\s\S]*slugHistory(:| =) formerSlugs\(\1\)/, file);
  }
});

test("a referral counts for a card that can be opened, and the answer names nobody", async () => {
  const token = await signAccessToken("reader");
  const redeem = async (code: string) => (await ask("v1/referrals/redeem", "POST", {}, { token, body: { code } })).text;
  assert.deepEqual([await redeem("moved-card"), await redeem("private-card"), await redeem("no-such-card")], ['{"created":true}', '{"created":false}', '{"created":false}']);
});

test("the inbox is the operator's own: its routes, its pages, and the channels its webhooks write to", async () => {
  const routes = source.filter(({ file }) => file.startsWith("src/app/api/inbox/"));
  assert.equal(routes.length, 19);
  for (const { file, text } of routes) {
    const methods = text.match(/export async function (GET|POST|PUT|PATCH|DELETE)\(/g)!.length;
    const webhook = file.includes("/webhooks/");
    assert.equal(text.match(webhook ? /= await findInboxChannel\(channelId, "\w+"\);/g : /\bawait requireAdmin\(req\);/g)?.length, methods, file);
    if (webhook) assert.doesNotMatch(text, /\binboxChannel\b|inboxMessage\.\w+\(\{\s*where: \{ externalId: status\.id \}/, file);
  }
  assert.match(source.find((s) => s.file === "src/lib/inbox/repository.ts")!.text, /inboxChannel\.findFirst\(\{ where: \{ id, type, user: \{ role: "ADMIN" \} \} \}\)/);
  for (const page of ["inbox", "channels", "playbooks"]) {
    assert.match(source.find((s) => s.file === `src/app/[locale]/dashboard/${page}/page.tsx`)!.text, /export default async function \w+\([^)]*\) \{\s*await requireAdminPage\(params\.locale\);/, page);
  }
  assert.match(source.find((s) => s.file === "src/lib/auth/admin-page.ts")!.text, /if \(user\?\.role !== "ADMIN"\)\s*redirect\(/);
  const token = await signAccessToken("reader");
  const asked = async (role: string) => { store.role = role; return (await ask("inbox/channels", "GET", {}, { token })).status; };
  assert.deepEqual([await asked("USER"), await asked("ADMIN")], [403, 200]);
  store.role = "USER";
});

test("the words an automation looks for are words, not a search pattern", async () => {
  const { emailToQuoteDraft } = unwrap<typeof import("../../src/lib/inbox/playbooks/templates/email-to-quote-draft.ts")>(await import("../../src/lib/inbox/playbooks/templates/email-to-quote-draft.ts"));
  const run = async (body: string, matchKeywords?: unknown) => (await emailToQuoteDraft.run({ user: {}, thread: { channelType: "email" }, message: { body }, playbook: { triggerConfig: { matchKeywords } } } as never)).summary;
  const none = "skipped — no RFQ keyword match";
  assert.equal(await run("Can you send me a price?", [".*", "(a+)+$"]), none);
  assert.equal(await run("Can you send me a price?"), none);
  for (const own of [["PRICE"], [" price "], ["x", "send"]]) assert.notEqual(await run("Can you send me a price?", own), none, String(own));
  assert.notEqual(await run("Bitte ein Angebot"), none);
  const built = source.filter(({ file }) => file.startsWith("src/lib/inbox/") || file.startsWith("src/app/api/inbox/")).filter(({ text }) => /\bRegExp\(/.test(text));
  assert.deepEqual(built.map(({ file }) => file), []);
});

test("the voice pages share one check", () => {
  const pages = source.filter(({ file, text }) => /^src\/app\/voice\/\[tenantSlug\]\/.*page\.tsx$/.test(file) && /\bprisma\b/.test(text));
  assert.equal(pages.length, 18);
  for (const { file, text } of pages) {
    const body = text.slice(text.indexOf("export default async function"));
    assert.match(body, /^[^{]*\{[^}]*\}[^{]*\{\s*const \{ tenantSlug(, \w+)? \} = await params;\s*await requireTenantPage\(tenantSlug\);/, file);
    assert.doesNotMatch(text.slice(0, text.indexOf("export default async function")), /\bprisma\.|generateMetadata/, file);
  }
});

test("the card page takes its words from the card, never from the address", () => {
  assert.deepEqual(source.find((s) => s.file === "src/components/cards/smart/ExchangeButton.tsx")!.text.match(/setMySlug\([^)]*\)+|searchParams\.get\("visitor"\)|get\("visitor"\)/g), ["setMySlug(stored.trim())", "setMySlug(trimmed)"], "which card is one's own");
  const page = source.find((s) => s.file === "src/app/c/[slug]/page.tsx")!.text;
  const read = Array.from(page.matchAll(/\bsp(\.\w+|\[)/g), (m) => m[1]);
  assert.deepEqual([...new Set(read)].sort(), [".lang", ".link", ".owner"]);
  assert.match(page, /source=\{await visitSource\(order\.id, sp\.link\)\}/);
});

test("a contact file names the visit in the words of the owner's short link, never in words from the address", async () => {
  const visit = async (query: string) => (await ask("cards/[slug]/vcard", "GET", { slug: "open-card" }, { query })).text.replace(/\r?\n[ \t]/g, "").match(/Source: [^\r\n]*/)?.[0];
  assert.equal(await visit("?link=fair-26&event=Typed%20in"), "Source: Messe Berlin");
  for (const typed of ["?event=Typed%20in", "?src=Typed&campaign=Typed&medium=Typed&location=Typed", "?link=other&event=Typed"]) assert.equal(await visit(typed), undefined, typed);
});

test("the server opens only uploaded pictures of a card, whatever address stands on it", async (t) => {
  const asked: string[] = [];
  const png = createCanvas(30, 20).toBuffer("image/png");
  let answer = () => new Response(png);
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, "error");
    asked.push(url);
    return answer();
  });
  for (const address of [
    null, "", "http://127.0.0.1:5432/x.png", "https://example.com/a.png", "//example.com/a.png", `${SITE}.example.com${UPLOAD}`, `${SITE}@example.com${UPLOAD}`,
    "/api/cards/clara-weber/vcard", "/api/uploads/cards/../../x.png", "/api/uploads/cards/0123456789abcdef/%2e%2e/x.png", `${UPLOAD}?x=1`, `${UPLOAD}#x`, `${UPLOAD}\n`,
    UPLOAD.replace(".png", ".mp4"), UPLOAD.replace(".png", ".svg"), "https://x.public.blob.vercel-storage.com.example.com/cards/a/b.png",
  ]) {
    assert.equal(await loadOwnPicture(address, SITE), null, String(address));
    assert.equal(mayBecomePicture(address, null, SITE), !address, String(address));
  }
  assert.deepEqual(asked, []);
  assert.deepEqual(await loadOwnPicture(UPLOAD, `${SITE}/`), { mime: "image/png", bytes: png });
  assert.deepEqual(asked, [SITE + UPLOAD]);
  assert.equal(ownPictureUrl(SITE + UPLOAD, SITE), SITE + UPLOAD);
  assert.equal(ownPictureUrl(UPLOAD.slice(4), SITE), SITE + UPLOAD.slice(4));
  assert.equal(await loadOwnPicture(UPLOAD, SITE, 10), null, "larger than allowed");
  for (const other of [() => new Response("<svg/>", { headers: { "content-type": "image/png" } }), () => new Response(png, { status: 404 }), () => { throw new Error("offline"); }]) {
    answer = other;
    assert.equal(await loadOwnPicture(UPLOAD, SITE), null);
  }
});

test("a photo of every accepted type is read, and one that is broken or unfolds too far is left out", async (t) => {
  const drawn = (alpha: string) => {
    const canvas = createCanvas(30, 20);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = `rgba(200, 90, 20, ${alpha})`;
    ctx.fillRect(0, 0, 30, 20);
    return canvas;
  };
  const extended = drawn("1").toBuffer("image/webp"); // the canvas always writes the extended form, "VP8X"
  const simple = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP", "latin1"), extended.subarray(extended.indexOf("VP8 "))]);
  simple.writeUInt32LE(simple.length - 8, 4);
  const lossless = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8L\0\0\0\0\x2f", "latin1"), Buffer.alloc(8)]);
  lossless.writeUInt32LE(29 | (19 << 14), 21);
  // the file, and the same file with 40,000 x 40,000 (WebP: the most it can state) in its header
  const frame = (jpg: Buffer) => { let at = 2; while (jpg[at + 1] !== 0xc0) at += 2 + jpg.readUInt16BE(at + 2); return at; };
  const files: [string, Buffer, (copy: Buffer) => unknown][] = [
    ["png", drawn("1").toBuffer("image/png"), (b) => (b.writeUInt32BE(40_000, 16), b.writeUInt32BE(40_000, 20))],
    ["jpeg", drawn("1").toBuffer("image/jpeg"), (b) => (b.writeUInt16BE(40_000, frame(b) + 5), b.writeUInt16BE(40_000, frame(b) + 7))],
    ["webp", simple, (b) => (b.writeUInt16LE(16_383, 26), b.writeUInt16LE(16_383, 28))],
    ["webp", drawn("0.5").toBuffer("image/webp"), (b) => (b.writeUIntLE(39_999, 24, 3), b.writeUIntLE(39_999, 27, 3))],
    ["webp", lossless, (b) => b.writeUInt32LE(0x0fffffff, 21)],
  ];
  assert.deepEqual(files.slice(2).map(([, bytes]) => bytes.toString("latin1", 12, 16)), ["VP8 ", "VP8X", "VP8L"]);
  let bytes = Buffer.alloc(0);
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array(bytes)));
  for (const [type, file, enlarge] of files) {
    bytes = file;
    assert.equal((await loadOwnPicture(UPLOAD, SITE))?.mime, `image/${type}`);
    bytes = Buffer.from(file);
    enlarge(bytes);
    assert.equal(await loadOwnPicture(UPLOAD, SITE), null, `${type} that unfolds too far`);
    bytes = file.subarray(0, 14);
    assert.equal(await loadOwnPicture(UPLOAD, SITE), null, `${type} that breaks off`);
  }
  // next/og draws PNG and JPEG; a WebP is left out before it gets there
  for (const [type, file] of files) {
    bytes = file;
    const address = pictureDataUrl(await loadOwnPicture(UPLOAD, SITE));
    assert.equal(address, type === "webp" ? null : `data:image/${type};base64,${file.toString("base64")}`);
  }
});

test("a QR code scans with a photo in the middle, also when the photo is an unfinished file", async () => {
  const photo = createCanvas(400, 300);
  photo.getContext("2d").fillRect(0, 0, 400, 300);
  const [png, jpeg] = [photo.toBuffer("image/png"), photo.toBuffer("image/jpeg")];
  const address = (mime: string, bytes: Buffer) => pictureDataUrl({ mime, bytes });
  const seen: string[] = [];
  for (const centerImage of [null, address("image/png", png), address("image/jpeg", jpeg), address("image/png", png.subarray(0, 33)), address("image/jpeg", jpeg.subarray(0, 200)), "data:image/png;base64,AAAA"]) {
    const { bytes, contentType } = await renderQr({ data: `${SITE}/c/clara-weber`, preset: "rounded", primary: "#15120F", accent: "#B4552D", format: "png", centerImage });
    assert.equal(contentType, "image/png");
    const image = await loadImage(bytes);
    const canvas = createCanvas(image.width, image.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    assert.equal(jsQR(new Uint8ClampedArray(data), image.width, image.height)?.data, `${SITE}/c/clara-weber`);
    seen.push(bytes.toString("base64"));
  }
  assert.notEqual(seen[1], seen[0], "the photo is in the code");
  assert.equal(seen[5], seen[0], "what is no picture leaves the plain code");
  // uploaded files go to next/og only; this one reads the pictures it has ordered itself
  assert.deepEqual(source.filter(({ text }) => /\bloadImage\b/.test(text)).map(({ file }) => file), ["src/lib/qr/ai-art.ts"]);
});

test("a card keeps the picture it has, and a new one must be an upload", () => {
  const old = "https://example.com/old.png";
  assert.equal(mayBecomePicture(old, old, SITE), true);
  assert.equal(mayBecomePicture(old, UPLOAD, SITE), false);
  for (const next of [UPLOAD, SITE + UPLOAD, null, undefined, ""]) assert.equal(mayBecomePicture(next, old, SITE), true, String(next));
});

/** Files whose code opens an address. All of them are fixed hosts, or go through own-picture.ts and post-public.ts. */
const OPENS_ADDRESSES = [
  "src/app/api/auth/google/callback/route.ts", "src/app/api/inbox/ai/probe/route.ts", "src/app/api/opso/card-preview/route.ts",
  "src/app/api/opso/card-reservation/route.ts", "src/app/api/v1/auth/google/route.ts", "src/app/api/voice/[tenantId]/integrations/[integId]/test/route.ts",
  "src/lib/email/client.ts", "src/lib/inbox/ai/claude.ts", "src/lib/inbox/ai/transcribe.ts", "src/lib/inbox/channels/telegram/client.ts",
  "src/lib/inbox/channels/whatsapp/client.ts", "src/lib/lead-esp.ts", "src/lib/locale-routing.ts", "src/lib/notifications.ts", "src/lib/own-picture.ts",
  "src/lib/post-public.ts", "src/lib/push.ts", "src/lib/qr/ai-art.ts", "src/lib/voice/notifications.ts", "src/lib/voice/processing.ts", "src/middleware.ts",
];

test("a stored drawing is shown and runs nothing; new uploads are photos", async () => {
  const { STORAGE_LIMITS } = unwrap<typeof import("../../src/lib/storage.ts")>(await import("../../src/lib/storage.ts"));
  assert.deepEqual([...STORAGE_LIMITS.allowedImage].sort(), ["image/jpeg", "image/png", "image/webp"]);

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "uploads-"));
  fs.mkdirSync(path.join(folder, "public/uploads/cards/a"), { recursive: true });
  for (const name of ["logo.svg", "photo.png"]) fs.writeFileSync(path.join(folder, "public/uploads/cards/a", name), "x");
  const home = process.cwd();
  process.chdir(folder);
  try {
    const { GET } = unwrap<{ GET: (req: Request, at: { params: { path: string[] } }) => Promise<Response> }>(await import("../../src/app/api/uploads/[...path]/route.ts"));
    const rule = async (name: string) => {
      const res = await GET(new Request("https://opsolid.de/"), { params: { path: ["cards", "a", name] } });
      assert.equal(res.status, 200, name);
      await res.arrayBuffer();
      return res.headers.get("content-security-policy");
    };
    assert.match((await rule("logo.svg")) ?? "", /^default-src 'none';.*\bsandbox$/);
    assert.equal(await rule("photo.png"), null);
  } finally {
    process.chdir(home);
    fs.rmSync(folder, { recursive: true, force: true });
  }

  const config = unwrap<{ headers: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]> }>(await import("../../next.config.mjs"));
  const older = (await config.headers()).find((h) => h.source === "/uploads/:path*");
  assert.match(older?.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "", /\bsandbox$/);
});

test("a new place where the server opens an address has to be added here on purpose", () => {
  const found = source.filter(({ file, text }) => /^src\/(lib|app\/(api|c|l)|middleware)\b/.test(file) && /\bfetch\s*\(|\bhttps?\.request\b|from "(node:)?https?"/.test(text)).map((s) => s.file);
  assert.deepEqual(found.sort(), [...OPENS_ADDRESSES].sort());
});

test("a message to a typed-in address reaches public addresses only", async (t) => {
  for (const ip of ["127.0.0.1", "10.0.0.8", "172.18.0.2", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:0:1::1", "ff02::1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["93.184.215.14", "2a00:1450:4001:80e::200e", "2003:c0:1::1"]) assert.equal(isPrivateAddress(ip), false, ip);

  let reached = 0;
  const server = http.createServer((_, res) => { reached++; res.end(); });
  const port = await new Promise<number>((done) => server.listen(0, "127.0.0.1", () => done((server.address() as { port: number }).port)));
  t.after(() => server.close());
  const send = (host: string) => postPublic(`http://${host}:${port}/`, {}, "{}", 2000);
  for (const host of ["127.0.0.1", "localhost", "2130706433", "0x7f.1", "[::1]", "[::ffff:127.0.0.1]"]) await assert.rejects(send(host), host);
  await assert.rejects(postPublic("file:///etc/hosts", {}, "{}", 2000), /unsupported_protocol/);

  // A name that is public when it is checked and private when it is dialled.
  const { lookup } = dns;
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.215.14", family: 4 }]);
  dns.lookup = ((_: string, options: { all?: boolean }, done: (...a: unknown[]) => void) => (options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4))) as unknown as typeof lookup;
  syncBuiltinESMExports();
  t.after(() => { dns.lookup = lookup; syncBuiltinESMExports(); });
  await assert.rejects(send("changes.example.com"), /private_ip/);
  assert.equal(reached, 0);
});

test("limits count a whole IPv6 network, an amount per day and every file of a card", () => {
  const from = (ip: string) => clientIp(new Request(SITE, { headers: { "x-forwarded-for": ip } }));
  assert.equal(from("2001:db8:1:2::1"), from("2001:db8:1:2:ffff::9"));
  assert.notEqual(from("2001:db8:1:2::1"), from("2001:db8:1:3::1"));
  assert.notEqual(from("::ffff:203.0.113.9"), from("::ffff:203.0.113.10"));

  assert.deepEqual([60, 40, 1].map((n) => withinTotal("test::sum", n, 100, 60_000)), [true, true, false]);
  assert.equal(withinTotal("test::other", 100, 100, 60_000), true);
  const long = "x".repeat(5000);
  assert.deepEqual([1, 2].map((n) => hitWindow(`${long}${n}`, 1, 60_000).ok), [true, false], "an over-long name is one name");

  const file = (length: number) => new Request(SITE, { method: "POST", body: "x", headers: { "content-length": String(length) } });
  const MB = 1024 * 1024;
  for (const status of ["CANCELLED", "REFUNDED", "PENDING_PAYMENT"]) assert.equal(uploadRefusal(file(10), { id: "closed", status }, 5 * MB), 409, status);
  assert.equal(uploadRefusal(file(6 * MB), { id: "a", status: "PUBLISHED" }, 5 * MB), 413);
  assert.deepEqual(Array.from({ length: 6 }, () => uploadRefusal(file(100 * MB), { id: "b", status: "PUBLISHED" }, 100 * MB)), [null, null, null, null, null, 429]);
  assert.deepEqual(Array.from({ length: 61 }, () => uploadRefusal(file(10), { id: "c", status: "PUBLISHED" }, MB)).filter(Boolean), [429]);
});
