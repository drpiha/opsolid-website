// =============================================================================
// Server-side QR generator — renders styled QR codes as PNG or SVG bytes
// without bringing jsdom into the runtime. We use:
//
//   • `qrcode` (already a dep) for the matrix → SVG string baseline.
//   • `@napi-rs/canvas` to rasterize for PNG output.
//   • `next/og` to put the logo or photo in the center for `withLogo` /
//     `withPhoto` requests.
//
// Why not qr-code-styling on the server? It depends on a DOM (jsdom) which
// adds ~10 MB to the Vercel function bundle. We keep its richer style space
// in the *client* widget (live preview), and persist the chosen preset so
// the server can render the same look with these simpler primitives.
//
// Note on visual fidelity: the server output is "good enough" for OG share
// images and downloadable cards. The hi-res customer-facing QR shown in the
// widget is the client-rendered one, saved to storage on confirmation, and
// the OG/share routes prefer that saved bytes over the on-the-fly server
// fallback when present (`order.qrStyle.savedUrl`).
// =============================================================================

import QRCode from "qrcode";
import { createElement } from "react";
import { ImageResponse } from "next/og";
import { createCanvas } from "@napi-rs/canvas";
import { getPreset, type QrPreset } from "@/lib/qr/presets";

export interface RenderQrArgs {
  /** Payload encoded into the QR — usually the full https URL. */
  data: string;
  preset?: string | null;
  primary?: string | null;
  accent?: string | null;
  background?: string | null;
  /** Pixel size of the output square (PNG only). 480 = sharp on retina. */
  size?: number;
  /** Optional center overlay: a PNG or JPEG as a data address (`pictureDataUrl`). This file opens no other address. */
  centerImage?: string | null;
  /** Output format. */
  format: "png" | "svg";
}

const DEFAULT_SIZE = 480;
const CENTER_RATIO = 0.22; // 22% of QR side — fits comfortably under ECC level H

function resolveColors(preset: QrPreset, args: RenderQrArgs) {
  const dark = args.primary ?? preset.defaultPrimary;
  const light = args.background ?? preset.defaultBackground;
  return { dark, light };
}

/**
 * Render a QR code with the requested preset and colors. Returns the raw
 * bytes plus the MIME type so an API route can stream them directly.
 *
 * Center overlay handling: when `centerImage` is set we punch a same-color
 * background hole in the QR matrix (qrcode's `margin: 2` gives us breathing
 * room) and draw the loaded image inside it. ECC level "H" (~30% recovery)
 * keeps the code scannable even with the center obscured.
 */
export async function renderQr(
  args: RenderQrArgs
): Promise<{ bytes: Buffer; contentType: string }> {
  const preset = getPreset(args.preset);
  const { dark, light } = resolveColors(preset, args);
  const size = args.size ?? DEFAULT_SIZE;

  if (args.format === "svg") {
    // SVG path: qrcode lib emits a clean <svg> with the desired colors. We
    // don't try to fake the rounded/dots/diamond looks here — the saved
    // client-rendered PNG (when present) is what end-users see. SVG is a
    // backup for printers and high-DPI marketing.
    const svg = await QRCode.toString(args.data, {
      type: "svg",
      errorCorrectionLevel: "H",
      margin: 2,
      width: size,
      color: { dark, light },
    });
    return {
      bytes: Buffer.from(svg, "utf-8"),
      contentType: "image/svg+xml; charset=utf-8",
    };
  }

  // PNG path: render the QR onto a canvas, then composite the center overlay
  // when provided. We let qrcode draw to a temp canvas first because it
  // accepts any CanvasRenderingContext2D-shape — @napi-rs/canvas counts.
  const baseCanvas = createCanvas(size, size);
  await QRCode.toCanvas(
    baseCanvas as unknown as HTMLCanvasElement,
    args.data,
    {
      errorCorrectionLevel: "H",
      margin: 2,
      width: size,
      color: { dark, light },
    }
  );

  const plain = { bytes: baseCanvas.toBuffer("image/png"), contentType: "image/png" };
  if (!args.centerImage) return plain;

  // Center overlay: a rounded backdrop in the background color with a ring in the accent color, then the picture as a
  // circle. ECC H means the code stays scannable beneath the hole. next/og draws it, as it does the share pictures.
  const overlaySide = Math.round(size * CENTER_RATIO);
  const padding = Math.max(6, Math.round(overlaySide * 0.08));
  const backdropSide = overlaySide + padding * 2;
  const ring = Math.max(2, Math.round(backdropSide * 0.04));
  const middle = (side: number) =>
    ({ position: "absolute", left: (size - side) / 2, top: (size - side) / 2, width: side, height: side }) as const;
  const backdrop = {
    ...middle(backdropSide + ring),
    background: light,
    border: `${ring}px solid ${args.accent ?? preset.defaultAccent ?? light}`,
    borderRadius: Math.round(backdropSide * 0.22) + ring / 2,
  };
  const picture = { ...middle(overlaySide), borderRadius: overlaySide / 2, objectFit: "cover" } as const;
  try {
    const drawn = new ImageResponse(
      createElement(
        "div",
        { style: { display: "flex", width: size, height: size } },
        createElement("img", { src: `data:image/png;base64,${plain.bytes.toString("base64")}`, style: middle(size) }),
        createElement("div", { style: backdrop }),
        createElement("img", { src: args.centerImage, style: picture }),
      ),
      { width: size, height: size },
    );
    return { ...plain, bytes: Buffer.from(await drawn.arrayBuffer()) };
  } catch (err) {
    console.warn("[qr] center image failed, returning plain QR:", err);
    return plain;
  }
}
