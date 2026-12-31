import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { safeEqual } from "./tenant-token";

/** Every page of a tenant calls this first. */
export async function requireTenantPage(tenantSlug: string): Promise<void> {
  const token = (await cookies()).get("voice_token")?.value ?? "";
  const tenant = await prisma.voiceTenant.findUnique({ where: { slug: tenantSlug }, select: { tenantToken: true } });
  if (!tenant || !token || !safeEqual(token, tenant.tenantToken)) notFound();
}
