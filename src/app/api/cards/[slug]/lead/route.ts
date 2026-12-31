// =============================================================================
// POST /api/cards/[slug]/lead
//
// Stores a CardLead row from the public Smart Card "Bilgilerimi Gönder" form.
// Source tracking (?src=…&campaign=…&event=…) is captured from the URL query
// string and persisted alongside the lead so the card owner can see where
// each contact came from.
//
// Phase 1: persists to DB. Phase 2 will add: SMTP notification, admin
// dashboard listing, lead status workflow (new → contacted → qualified …).
// =============================================================================

import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { clientIp, hitWindow } from "@/lib/auth/rate-limit";
import { smallJson } from "@/lib/small-body";
import { publicCardContentAccess } from "@/lib/cards/content-access";
import { readSourceFromSearchParams } from "@/components/cards/smart/SmartCardSource";
import { renderLeadNotification } from "@/lib/email/templates/lead-notification";
import { sendCustomerEmail } from "@/lib/email/send";
import { normalizeLocale } from "@/lib/email/shell";
import { dispatchWebhook } from "@/lib/webhook";
import { sendLeadTelegram } from "@/lib/notifications";
import { forwardLeadToEsp } from "@/lib/lead-esp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LeadInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().email().max(200).optional().or(z.literal("").transform(() => undefined)),
  phone: z.string().trim().max(40).optional().or(z.literal("").transform(() => undefined)),
  company: z.string().trim().max(160).optional().or(z.literal("").transform(() => undefined)),
  message: z.string().trim().max(2000).optional().or(z.literal("").transform(() => undefined)),
  interest: z.string().trim().max(160).optional().or(z.literal("").transform(() => undefined)),
  meetingContext: z.string().trim().max(160).optional().or(z.literal("").transform(() => undefined)),
  consent: z.literal(true),
});

// Tight per-IP rate limit. The lead form is the most abuse-prone surface
// (random bots, form-spam crawlers); cap at 5 submissions / 10 minutes per
// (slug, ip) combination. Stored in a process-local Map — fine for a single
// container; revisit if we move to multi-instance deploys.
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
// Every message is stored. The last mail before a pause says that further ones come without a mail.
const MAILS_PER_HOUR = 20;

export async function POST(
  req: Request,
  { params }: { params: { slug: string } },
) {
  const slug = params.slug;

  if (!hitWindow(`lead::${slug}::${clientIp(req)}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS).ok) {
    return NextResponse.json(
      { error: "Zu viele Anfragen. Bitte später erneut versuchen." },
      { status: 429 },
    );
  }

  const order = await prisma.cardOrder.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      status: true,
      visibility: true,
      contactEmail: true,
      contactName: true,
      locale: true,
      editToken: true,
      // M1 — Form-builder-lite. We read the contactForm config off cardData
      // and (when enabled) forward the submission to the configured ESP /
      // webhook in addition to the existing email + Telegram + dispatchWebhook
      // paths. Reading at SELECT time keeps the route a single round-trip.
      cardData: true,
    },
  });
  if (!order || publicCardContentAccess(order, { cookieHeader: req.headers.get("cookie") }) !== "allowed") {
    return NextResponse.json({ error: "Karte nicht gefunden." }, { status: 404 });
  }

  const body = await smallJson(req, 16 * 1024);
  if (body === null) {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }
  const parsed = LeadInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Eingabe ungültig." },
      { status: 400 },
    );
  }

  const url = new URL(req.url);
  const source = readSourceFromSearchParams(url.searchParams);

  const lead = await prisma.cardLead.create({
    data: {
      orderId: order.id,
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone,
      message: parsed.data.message ?? null,
      interest: parsed.data.interest ?? null,
      meetingContext: parsed.data.meetingContext ?? null,
      company: parsed.data.company ?? null,
    },
  });

  // Fire-and-forget email notification to the card owner. SMTP is optional
  // (sendCustomerEmail no-ops with a warn log when env is missing) so we
  // never block the visitor's submit on mail delivery.
  const { ok: notify, left } = hitWindow(`lead::mails::${order.id}`, MAILS_PER_HOUR, 60 * 60 * 1000);
  if (notify) void notifyCardOwner({ order, parsed: parsed.data, source, slug, pauseAfter: left === 0 ? MAILS_PER_HOUR : undefined });

  // Fire-and-forget Telegram notification to the card owner.
  if (notify) void sendLeadTelegram({
    ownerName: order.contactName,
    cardSlug: slug,
    orderId: order.id,
    editToken: order.editToken,
    visitor: {
      name: parsed.data.name,
      email: parsed.data.email ?? null,
      phone: parsed.data.phone ?? null,
      company: parsed.data.company ?? null,
      meetingContext: parsed.data.meetingContext ?? null,
      message: parsed.data.message ?? null,
    },
  });

  // Fire-and-forget outbound CRM webhook. Failures are logged to Sentry and
  // never block the response. We only emit a structured subset of the lead
  // fields — internal IDs and the unparsed concatenated `message` blob stay
  // out of the envelope so receivers see the same shape regardless of how
  // we evolve the storage schema.
  dispatchWebhook(order.id, "lead.created", {
    id: lead.id,
    slug,
    name: parsed.data.name,
    email: parsed.data.email ?? null,
    phone: parsed.data.phone ?? null,
    company: parsed.data.company ?? null,
    message: parsed.data.message ?? null,
    interest: parsed.data.interest ?? null,
    source: {
      src: source.src,
      campaign: source.campaign,
      event: source.event,
    },
    createdAt: lead.createdAt.toISOString(),
  });

  // M1 — Form-builder-lite ESP integration. When the owner has configured
  // a Mailchimp / MailerLite / generic webhook on cardData.contactForm.esps,
  // forward the submission. Fire-and-forget — visitor never blocks on a
  // 3rd-party ESP latency spike, and a failed forward stays out of the
  // visitor's response (logged for the owner's later debugging).
  void forwardLeadToEsp(order.cardData, {
    name: parsed.data.name,
    email: parsed.data.email ?? null,
    phone: parsed.data.phone ?? null,
    company: parsed.data.company ?? null,
    message: parsed.data.message ?? null,
    interest: parsed.data.interest ?? null,
    slug,
    leadId: lead.id,
  });

  return NextResponse.json({ ok: true });
}

async function notifyCardOwner(args: {
  order: { id: string; contactEmail: string; contactName: string; locale: string; editToken: string | null };
  parsed: z.infer<typeof LeadInputSchema>;
  source: ReturnType<typeof readSourceFromSearchParams>;
  slug: string;
  pauseAfter?: number;
}) {
  try {
    const { order, parsed, source, slug, pauseAfter } = args;
    const locale = normalizeLocale(order.locale);
    const { subject, html, text } = renderLeadNotification(
      {
        ownerName: order.contactName,
        cardSlug: slug,
        orderId: order.id,
        visitor: {
          name: parsed.name,
          email: parsed.email ?? null,
          phone: parsed.phone ?? null,
          company: parsed.company ?? null,
          message: parsed.message ?? null,
          interest: parsed.interest ?? null,
          meetingContext: parsed.meetingContext ?? null,
        },
        source: {
          src: source.src,
          campaign: source.campaign,
          event: source.event,
          location: source.location,
        },
        pauseAfter,
      },
      locale,
    );
    await sendCustomerEmail({
      to: order.contactEmail,
      subject,
      html,
      text,
      // Hitting "Reply" emails the visitor directly when they provided one.
      replyTo: parsed.email,
    });
  } catch (err) {
    console.error("[lead] notify-owner failed:", err);
  }
}
