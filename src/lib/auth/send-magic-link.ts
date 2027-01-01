import { hitWindow } from "@/lib/auth/rate-limit";
import { issueMagicLink } from "@/lib/auth/magic-link";
import { sendEmail } from "@/lib/email/client";
import { magicLinkSubject, renderMagicLinkHtml, renderMagicLinkText } from "@/lib/email/templates/magic-link";

type Copy = Parameters<typeof magicLinkSubject>[0];
const MAILS_PER_HOUR = 5;

/**
 * Mails a sign-in link to an address that has an account or a card, at most five an hour over both routes that ask for
 * one. The routes answer first and do not wait for it, so an answer says nothing about the address, not even by its speed.
 */
export async function sendMagicLink(email: string, locale: Copy = "de"): Promise<void> {
  try {
    if (!hitWindow(`magic::to::${email}`, MAILS_PER_HOUR, 60 * 60 * 1000).ok) return;
    const issued = await issueMagicLink(email, locale);
    if (!issued) return;
    // The app link stands beside the web link: the mail may be opened on a phone or on a desktop.
    const copy = { link: issued.link, appLink: issued.appLink, locale };
    const sent = await sendEmail({ to: email, subject: magicLinkSubject(locale), html: renderMagicLinkHtml(copy), text: renderMagicLinkText(copy) });
    if (!sent.ok) console.error("[magic-link] mail not sent", { error: sent.error });
    else if (sent.messageId === "console-dev") console.error("[magic-link] no email provider configured");
  } catch (err) {
    console.error("[magic-link] failed", { error: err instanceof Error ? err.name : "unknown" });
  }
}
