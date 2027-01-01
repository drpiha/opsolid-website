// =============================================================================
// Dashboard layout — B0.5
//
// Server component. Validates the session cookie via requireUser; on failure
// redirects to /{locale}/login?next=/dashboard/cards (B0.2 auth guard pattern).
// Renders DashboardChrome (sticky topbar) + children below it.
// =============================================================================

import "@/app/globals.css";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { getSessionUser, REFRESH_COOKIE_NAME } from "@/lib/auth/session";
import { DashboardChrome } from "./DashboardChrome";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Dashboard · OpSolid",
  robots: { index: false, follow: false },
};

interface Props {
  children: React.ReactNode;
  params: { locale: string };
}

export default async function DashboardLayout({ children, params }: Props) {
  const { locale } = params;

  // Resolve the user from the refresh cookie directly in the layout so we can
  // pass the email to DashboardChrome without an extra data fetch in the page.
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(REFRESH_COOKIE_NAME)?.value ?? null;
  const user = refreshToken ? await getSessionUser(refreshToken) : null;

  if (!user) {
    const headersList = await headers();
    const xPathname = headersList.get("x-pathname") ?? "";
    const cleanPath = xPathname.split("?")[0];
    const nextPath = cleanPath.startsWith(`/${locale}/`)
      ? cleanPath.slice(1 + locale.length)
      : "/dashboard/cards";
    redirect(`/${locale}/login?next=${nextPath}`);
  }

  return (
    <div className="min-h-screen bg-bg-0">
      <DashboardChrome userEmail={user.email} locale={locale} isAdmin={user.role === "ADMIN"} />
      <main className="mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
        {children}
      </main>
    </div>
  );
}
