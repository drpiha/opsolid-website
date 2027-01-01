const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { NextResponse } = require('next/server');

const root = path.resolve(__dirname, '../..');
const now = new Date();
function card(id, patch = {}) {
  return {
    id, slug: id, contactName: id, status: 'PUBLISHED', visibility: 'public',
    cardData: { name: id, title: 'Synthetic title', tags: ['design'] },
    photoPath: null, logoPath: null, languages: ['en'], templateId: 1,
    openToNetworking: true, acceptingClients: true, publishedAt: now,
    city: 'Berlin', country: 'DE', userId: null,
    customDomain: null, customDomainVerified: false,
    ...patch,
  };
}
function project(row, select) {
  if (!row || !select) return row;
  return Object.fromEntries(Object.entries(select).map(([key, rule]) => {
    const value = row[key];
    if (rule === true) return [key, value];
    return [key, Array.isArray(value)
      ? value.map((item) => project(item, rule.select))
      : project(value, rule.select)];
  }));
}
function harness({ order = null, event = null, owner = false } = {}) {
  const calls = { album: 0, apple: 0, google: 0, qr: 0, assets: 0, mapped: [], stored: [], photos: [] };
  const prisma = {
    cardOrder: {
      findUnique: async (args) => project(order, args.select),
    },
    cardAlbumPhoto: {
      create: async ({ data }) => { calls.photos.push(data); return { id: 'photo-new', status: data.status }; },
      count: async () => { calls.album++; return 1; },
      findMany: async () => { calls.album++; return [{ id: 'photo-public', photoPath: '/synthetic/photo.png', caption: 'Public album', uploaderName: 'Demo', connectionId: null, connection: null, approvedAt: now }]; },
    },
    event: { findUnique: async (args) => project(event, args.select) },
    $transaction: async (operations) => Promise.all(operations),
  };
  class AuthError extends Error {}
  class EditTokenError extends Error { constructor(code) { super(code); this.code = code; this.status = 403; } }
  const ownerOnly = async () => { if (!owner) throw new EditTokenError('missing_token'); return order; };
  const limits = { maxBytes: 5 * 1024 * 1024, maxBytesHuman: '5 MB', maxVideoBytes: 100 * 1024 * 1024, maxVideoBytesHuman: '100 MB',
    maxVideoDurationSec: 60, allowedVideo: new Set(['video/mp4']), allowedImage: new Set(['image/png']) };
  const allowed = {
    'next/server': { NextResponse },
    'node:crypto': require('node:crypto'),
    '@/lib/prisma': { prisma },
    '@/lib/validation': { OrderStatus: { PUBLISHED: 'PUBLISHED' }, isEditable: (status) => status === 'PUBLISHED', CardDataSchema: { safeParse: (data) => ({ success: true, data }) }, AlbumUploadSchema: { safeParse: (data) => ({ success: true, data }) } },
    '@/lib/storage': { putAsset: async ({ kind }) => { calls.stored.push(kind); return { url: `/api/uploads/cards/x/${kind}`, key: 'x' }; }, STORAGE_LIMITS: limits },
    '@/lib/own-picture': { ownPictureUrl: (asset) => asset ?? null, loadOwnPicture: async (asset) => { if (asset) calls.assets++; return null; }, pictureDataUrl: () => null },
    '@/config/retired-sample-cards.json': require('../../src/config/retired-sample-cards.json'),
    '@/lib/cardAssetUrl': { resolveAssetUrl: (value) => value },
    '@/lib/auth/edit-token': { requireEditToken: ownerOnly, requireCardEditAccess: ownerOnly, EditTokenError },
    '@/lib/video-duration': { readVideoDurationSeconds: () => null },
    '@/lib/stripe': { getSiteUrl: () => 'https://example.test' },
    '@/lib/card-host': { publicCardUrlFor: (slug) => `https://example.test/c/${slug}` },
    '@/lib/qr/styled-server': { renderQr: async () => { calls.qr++; return { bytes: Buffer.from('synthetic-qr'), contentType: 'image/png' }; } },
    '@/lib/wallet/apple': { buildApplePass: async () => { calls.apple++; return Buffer.from('synthetic-pass'); } },
    '@/lib/wallet/google': { buildGoogleWalletJwt: async () => { calls.google++; return 'synthetic-wallet-jwt'; } },
    '@/lib/wallet/config': { WalletNotConfiguredError: class extends Error {} },
    '@/lib/auth/rate-limit': { hitWindow: () => ({ ok: true }), withinTotal: () => true, clientIp: () => 'synthetic' },
    '@/lib/auth/require-user': { AuthError, getOptionalUser: async () => null },
    '@/lib/api/v1/bearer-only': { requireBearerUser: async () => ({ id: 'requester' }) },
    '@/lib/api/v1/errors': { errorJson: (code, message, status) => NextResponse.json({ error: { code, message } }, { status }) },
    '@/lib/api/v1/cors': { applyCors: (response) => response, corsPreflight: () => new Response(null, { status: 204 }) },
    '@/lib/api/v1/rate-limit': { rateLimit: () => ({ ok: true }) },
    '@/lib/api/v1/card-mapping': {
      CARD_API_SELECT: { id: true, slug: true, status: true, visibility: true, cardData: true, contactName: true },
      toPublicApiCard: (row) => { calls.mapped.push(row.id); return { id: row.id, name: row.contactName }; },
    },
  };
  const cache = new Map();
  function load(relative) {
    if (cache.has(relative)) return cache.get(relative);
    const filename = path.join(root, relative);
    const module = { exports: {} };
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const requireSafe = (id) => {
      if (['@/lib/card-share-visibility', '@/lib/small-body', '@/lib/cards/retired-samples', '@/lib/cards/owner-upload', '@/lib/cards/drawn-once', '@/lib/qr/presets'].includes(id)) return load(`src/lib/${id.slice(6)}.ts`);
      if (id in allowed) return allowed[id];
      throw new Error(`Unstubbed dependency: ${id}`);
    };
    new vm.Script(compiled, { filename }).runInNewContext({ module, exports: module.exports, require: requireSafe,
      Response, Request, File, FormData, TextDecoder, Buffer, URL, Date, console, setTimeout, clearTimeout, process: { env: {} } });
    cache.set(relative, module.exports);
    return module.exports;
  }
  return { load, calls };
}

const protectedCards = [null,
  card('draft-marker', { status: 'DRAFT' }),
  card('private-marker', { visibility: 'private' }),
  card('password-marker', { cardData: { name: 'password-marker', password: 'synthetic-protection' } }),
];
const endpoints = [
  ['album', 'src/app/api/cards/[slug]/album/route.ts', 200],
  ['apple', 'src/app/api/cards/[slug]/wallet/apple/route.ts', 200],
  ['google', 'src/app/api/cards/[slug]/wallet/google/route.ts', 302],
  ['qr', 'src/app/api/qr/[slug]/route.ts', 200],
];
for (const [name, entry, publicStatus] of endpoints) {
  test(`${name}: missing, unpublished, private and password cards fail before data/render/signing`, async () => {
    for (const order of protectedCards) {
      const h = harness({ order });
      const response = await h.load(entry).GET(new Request('https://example.test/api/synthetic'), { params: { slug: 'synthetic' } });
      assert.equal(response.status, 404, `${name}: ${order?.id}`);
      assert.equal(response.headers.get('location'), null);
      assert.doesNotMatch(await response.text(), /private-marker|password-marker|draft-marker|synthetic-protection/);
      for (const field of ['album', 'apple', 'google', 'qr', 'assets']) assert.equal(h.calls[field], 0, field);
    }
  });
  test(`${name}: ordinary public cards retain the expected flow`, async () => {
    const h = harness({ order: card('public-demo') });
    const response = await h.load(entry).GET(new Request('https://example.test/api/synthetic'), { params: { slug: 'public-demo' } });
    assert.equal(response.status, publicStatus);
    assert.ok(h.calls[name] > 0);
  });
}

test('QR protected rows cannot escape through saved-art or AI-art redirect fast paths', async () => {
  for (const query of ['', '?ai=1', '?photo=1', '?logo=1']) {
    for (const visibility of ['private', 'public']) {
      const h = harness({ order: card('protected', { visibility,
        cardData: visibility === 'public' ? { password: 'synthetic' } : {},
        qrStyle: { savedUrl: 'https://example.test/private.png', ai: { generatedUrl: 'https://example.test/private-ai.png' } },
        photoPath: '/private-photo.png', logoPath: '/private-logo.png',
      }) });
      const response = await h.load('src/app/api/qr/[slug]/route.ts').GET(new Request(`https://example.test/api/qr/protected${query}`), { params: { slug: 'protected' } });
      assert.equal(response.status, 404); assert.equal(response.headers.get('location'), null);
      assert.equal(h.calls.qr, 0); assert.equal(h.calls.assets, 0);
    }
  }
});

const mixedRows = () => [card('public-demo'), ...protectedCards.filter(Boolean)];

test('event roster maps only published non-private non-password card identities', async () => {
  const event = { id: 'event-1', slug: 'synthetic-event', name: 'Synthetic event', isActive: true,
    startAt: now, endAt: new Date(now.getTime() + 3600000), attendees: mixedRows().map((row) => ({ card: row })),
  };
  const h = harness({ event });
  const response = await h.load('src/app/api/v1/events/[slug]/route.ts').GET(new Request('https://example.test/api/v1/events/synthetic-event'), { params: { slug: 'synthetic-event' } });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).attendees.map((row) => row.id), ['public-demo']);
  assert.deepEqual(h.calls.mapped, ['public-demo']);
});

// Two routes take files. Both belong to the owner of a card, and both decide before a byte of the file is read.
const uploads = [
  ['card files', 'src/app/api/uploads/route.ts', 'https://example.test/api/uploads?order=public-demo', { file: 'logo.png', kind: 'logo' }],
  ['card photos', 'src/app/api/cards/[slug]/album/route.ts', 'https://example.test/api/cards/public-demo/album', { photo: 'photo.png' }],
];
function upload(url, fields, declared) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value.endsWith('.png') ? new File([new Uint8Array(64)], value, { type: 'image/png' }) : value);
  const filled = new Request(url, { method: 'POST', body: form });
  let reads = 0;
  const source = filled.body.getReader();
  const body = new ReadableStream({ pull: async (c) => { reads++; const { done, value } = await source.read(); if (done) c.close(); else c.enqueue(value); } }, { highWaterMark: 0 });
  const headers = { 'content-type': filled.headers.get('content-type'), ...(declared ? { 'content-length': String(declared) } : {}) };
  return { request: new Request(url, { method: 'POST', body, headers, duplex: 'half' }), reads: () => reads };
}
for (const [name, entry, url, fields] of uploads) {
  const send = async (options, declared) => {
    const h = harness({ order: card('public-demo'), ...options });
    const { request, reads } = upload(url, fields, declared);
    const response = await h.load(entry).POST(request, { params: { slug: 'public-demo' } });
    return { status: response.status, reads: reads(), stored: h.calls.stored, photos: h.calls.photos };
  };
  test(`${name}: a stranger is refused before the file is read, and nothing is stored`, async () => {
    assert.deepEqual(await send({}, 1000), { status: 403, reads: 0, stored: [], photos: [] });
  });
  test(`${name}: the owner's file is stored once, and a card photo is shown at once`, async () => {
    const done = await send({ owner: true }, 1000);
    assert.ok(done.status === 200 || done.status === 201, String(done.status));
    assert.equal(done.stored.length, 1);
    assert.deepEqual(done.photos.map((p) => [p.uploaderType, p.status]), name === 'card photos' ? [['owner', 'APPROVED']] : []);
  });
  test(`${name}: a file that is too large, or whose size is not stated, is refused unread`, async () => {
    for (const declared of [200 * 1024 * 1024, 0]) {
      assert.deepEqual(await send({ owner: true }, declared), { status: 413, reads: 0, stored: [], photos: [] }, String(declared));
    }
  });
}
