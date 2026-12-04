import { mutate } from "swr";

export const DASHBOARD_SWR_OPTIONS = {
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  dedupingInterval: 60_000,
  keepPreviousData: true,
} as const;

export function invalidateClientDashboardCache(): void {
  void mutate(
    (key) =>
      Array.isArray(key) &&
      (key[0] === "dashboard_analise" ||
        key[0] === "dashboard_metrics" ||
        key[0] === "top_vendas")
  );
}
