import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser, REFRESH_COOKIE_NAME } from "@/lib/auth/session";
import { DEFAULT_LOCALE, isLocale } from "@/lib/i18n";

/** For pages that only the operator uses. Everybody else comes to their own cards, and from there to sign-in if need be. */
export async function requireAdminPage(locale: string): Promise<void> {
  const refreshToken = (await cookies()).get(REFRESH_COOKIE_NAME)?.value;
  const user = refreshToken ? await getSessionUser(refreshToken) : null;
  if (user?.role !== "ADMIN") redirect(`/${isLocale(locale) ? locale : DEFAULT_LOCALE}/dashboard/cards`);
}
