// =============================================================================
// /dashboard/playbooks — Hero automations (Kutasia Workspace Faz H)
// =============================================================================

import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/auth/admin-page";
import { PlaybooksClient } from "./PlaybooksClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Playbooks",
  robots: { index: false, follow: false },
};

export default async function PlaybooksPage({ params }: { params: { locale: string } }) {
  await requireAdminPage(params.locale);
  return <PlaybooksClient />;
}
