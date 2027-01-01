// =============================================================================
// Customer self-service edit endpoint — PATCH /api/card/edit/[orderId]?t=...
//
// Gate: `requireEditToken` (constant-time, per-order UUID). No admin bearer.
// Writable fields: cardData, brandPrimaryHex, brandAccentHex, photoPath,
// logoPath, and an optional designer hint that gets appended to designNotes.
// Non-writable: billingMode, template, contact email/name/phone (those need
// support — changing them after payment would break Stripe customer mapping).
//
// Blocks edits in PENDING_PAYMENT (not paid yet), CANCELLED, REFUNDED (archive
// states). Editing during AWAITING_DESIGN leaves a "customer edited — re-render
// before publish" flag in designNotes so the designer notices before going live.
// =============================================================================

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { CardDataInput, isEditable, OrderStatus } from "@/lib/validation";
import { EditTokenError, requireCardEditAccess } from "@/lib/auth/edit-token";
import { hitWindow } from "@/lib/auth/rate-limit";
import { getOptionalUser } from "@/lib/auth/require-user";
import { formerSlugs, isSlugAvailable, validateManualSlug } from "@/lib/slug";
import { getTemplateById } from "@/config/card-templates";
import { getSiteUrl } from "@/lib/stripe";
import { mayBecomePicture } from "@/lib/own-picture";
import { sendCustomerEmail } from "@/lib/email/send";
import { normalizeLocale } from "@/lib/email/shell";
import {
  renderCardLiveHtml,
  renderCardLiveText,
} from "@/lib/email/templates/card-live";

export const runtime = "nodejs";

const HOUR = 60 * 60 * 1000;
const SAVES_PER_HOUR = 120;

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a #rrggbb hex")
  .optional()
  .or(z.literal("").transform(() => undefined));

const PatchSchema = z.object({
  cardData: CardDataInput,
  /** Owner-switchable design template. Validated against the catalog below. */
  templateId: z.number().int().positive().optional(),
  brandPrimaryHex: hexColor,
  brandAccentHex: hexColor,
  photoPath: z
    .string()
    .max(500)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  logoPath: z
    .string()
    .max(500)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Phase 8 — optional slug rename. Only honored on PUBLISHED orders; the
   *  old slug is appended to slug_history for 308 redirects. */
  slug: z
    .string()
    .trim()
    .max(40)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Phase 8.1 — discovery visibility and networking flags. */
  visibility: z.enum(["public", "unlisted", "private"]).optional(),
  openToNetworking: z.boolean().optional(),
  acceptingClients: z.boolean().optional(),
  /** Card display language — what /c/[slug] renders (visitor ?lang= still
   *  overrides per view). Owner-changeable from the editor. */
  locale: z.enum(["de", "en", "tr"]).optional(),
  /** Optimistic concurrency — the order.updatedAt ISO string the client
   *  loaded. When provided and stale (another tab saved since), the PATCH
   *  is rejected with 409 version_conflict instead of last-write-wins.
   *  Optional so older clients and admin tooling keep working unchanged. */
  expectedVersion: z.string().datetime().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { orderId: string } }
) {
  try {
    const user = await getOptionalUser(req);
    const order = await requireCardEditAccess(req, params.orderId, user);

    if (!isEditable(order.status)) {
      return NextResponse.json(
        { error: "not_editable", status: order.status },
        { status: 409 }
      );
    }
    const limit = hitWindow(`card-save::${order.id}`, SAVES_PER_HOUR, HOUR);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds ?? 60) } }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const parsed = PatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 }
      );
    }
    const data = parsed.data;

    if (
      !mayBecomePicture(data.photoPath, order.photoPath, getSiteUrl()) ||
      !mayBecomePicture(data.logoPath, order.logoPath, getSiteUrl())
    ) {
      return NextResponse.json({ error: "picture_invalid" }, { status: 400 });
    }

    // Owner switched the design template. Guard against unknown ids so a bad
    // value can't point the renderer at a non-existent template.
    let nextTemplateId: number | null = null;
    if (data.templateId !== undefined && data.templateId !== order.templateId) {
      if (!getTemplateById(data.templateId)) {
        return NextResponse.json(
          { error: "template_invalid" },
          { status: 400 },
        );
      }
      nextTemplateId = data.templateId;
    }

    // If the designer is still preparing the first render, nudge them to
    // pick up the new input. Appended rather than overwriting so they can
    // still see their own prior internal notes.
    const designerHint =
      order.status === OrderStatus.AWAITING_DESIGN
        ? `[${new Date().toISOString()}] customer edited — re-render before publish`
        : null;

    const nextDesignNotes = designerHint
      ? [order.designNotes?.trim(), designerHint].filter(Boolean).join("\n")
      : order.designNotes;

    // Phase 8 — slug rename. Only meaningful on PUBLISHED orders. Validates
    // the new slug, checks uniqueness, then atomically swaps slug + appends
    // the old one to slug_history so old links keep working via 308 redirect.
    let nextSlug: string | null = null;
    let oldSlugForHistory: string | null = null;
    if (data.slug && data.slug !== order.slug) {
      if (order.status !== OrderStatus.PUBLISHED) {
        return NextResponse.json(
          { error: "slug_rename_unsupported_state", status: order.status },
          { status: 409 },
        );
      }
      const v = validateManualSlug(data.slug);
      if (!v.ok) {
        return NextResponse.json(
          { error: "slug_invalid", reason: v.reason },
          { status: 400 },
        );
      }
      if (!(await isSlugAvailable(v.slug, order))) {
        return NextResponse.json({ error: "slug_taken" }, { status: 409 });
      }
      nextSlug = v.slug;
      oldSlugForHistory = order.slug;
    }

    // Two-tab guard: reject saves based on a stale snapshot. Comparison is
    // ISO-string equality on updatedAt — cheap, and good enough for a single
    // editor session (no merge semantics intended).
    if (
      data.expectedVersion &&
      order.updatedAt.toISOString() !== data.expectedVersion
    ) {
      return NextResponse.json(
        { error: "version_conflict", currentVersion: order.updatedAt.toISOString() },
        { status: 409 }
      );
    }

    // The editor has no field for the password of a card: the stored one stays.
    const { password } = (order.cardData ?? {}) as { password?: string };

    const updated = await prisma.cardOrder.update({
      where: { id: order.id },
      data: {
        cardData: { ...data.cardData, password },
        ...(nextTemplateId !== null ? { templateId: nextTemplateId } : {}),
        brandPrimaryHex: data.brandPrimaryHex ?? null,
        brandAccentHex: data.brandAccentHex ?? null,
        photoPath: data.photoPath ?? null,
        logoPath: data.logoPath ?? null,
        designNotes: nextDesignNotes,
        // Phase 8.1 — persist discovery/visibility settings when provided.
        ...(data.visibility !== undefined ? { visibility: data.visibility } : {}),
        ...(data.openToNetworking !== undefined ? { openToNetworking: data.openToNetworking } : {}),
        ...(data.acceptingClients !== undefined ? { acceptingClients: data.acceptingClients } : {}),
        // Card display language when provided (explicit owner choice).
        ...(data.locale !== undefined ? { locale: data.locale } : {}),
        ...(nextSlug
          ? {
              slug: nextSlug,
              slugHistory: formerSlugs(order),
            }
          : {}),
      },
    });

    // Audit trail — status doesn't change, so from == to.
    await prisma.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        actor: "customer-self-edit",
        note: nextSlug
          ? `Customer renamed slug ${oldSlugForHistory} → ${nextSlug}`
          : (designerHint ?? "Customer edited card content"),
      },
    });

    // Notify the owner that their card was updated — fire-and-forget, once a
    // day, for five cards of one address. Reuses the card-live template (public + edit links) with an
    // "updated" subject. Wrapped so a render/SMTP failure can never fail an
    // already-persisted save.
    try {
      const updatedSlug = nextSlug ?? order.slug;
      const first = hitWindow(`card-updated::${order.id}`, 1, 24 * HOUR).ok && hitWindow(`cards-updated::${order.contactEmail.toLowerCase()}`, 5, 24 * HOUR).ok;
      if (first && order.contactEmail && updatedSlug && order.editToken) {
        const loc = normalizeLocale(order.locale);
        const updatedSubject =
          loc === "de"
            ? "Ihre Karte wurde aktualisiert"
            : loc === "tr"
              ? "Kartınız güncellendi"
              : "Your card was updated";
        const liveInput = {
          orderId: order.id,
          contactName: order.contactName || data.cardData.name || "",
          cardUrl: `${getSiteUrl()}/c/${updatedSlug}`,
          editToken: order.editToken,
          locale: loc,
          eventUrl: null,
        };
        void sendCustomerEmail({
          to: order.contactEmail,
          subject: updatedSubject,
          html: renderCardLiveHtml(liveInput),
          text: renderCardLiveText(liveInput),
        }).catch((err) =>
          console.error("[card/edit] update email failed:", err),
        );
      }
    } catch (err) {
      console.error("[card/edit] update email dispatch threw (non-fatal):", err);
    }

    return NextResponse.json({
      ok: true,
      slug: nextSlug ?? order.slug,
      // Fresh version for the client to rebase its next expectedVersion on.
      version: updated.updatedAt.toISOString(),
    });
  } catch (err) {
    if (err instanceof EditTokenError) {
      return NextResponse.json({ error: err.code }, { status: err.status });
    }
    console.error("[card/edit PATCH] unexpected error:", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
