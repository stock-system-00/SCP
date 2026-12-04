import { revalidateTag } from "next/cache";

export const DASHBOARD_CACHE_TTL_SECONDS = 3600;

export function dashboardStoreTag(ownerId: string, lojaId?: string | null): string {
  return `dashboard:${ownerId}:${lojaId || "all"}`;
}

export function dashboardOwnerTag(ownerId: string): string {
  return `dashboard:${ownerId}`;
}

export function invalidateDashboardCache(ownerId: string, lojaId?: string | null): void {
  if (!ownerId) return;
  revalidateTag(dashboardOwnerTag(ownerId), { expire: 0 });
  revalidateTag(dashboardStoreTag(ownerId, null), { expire: 0 });
  if (lojaId) {
    revalidateTag(dashboardStoreTag(ownerId, lojaId), { expire: 0 });
  }
}
