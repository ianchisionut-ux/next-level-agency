import type { CampaignStats } from "./types";

export const providers = ["google", "meta", "tiktok", "adsense"] as const;
export type Provider = (typeof providers)[number];
export const names: Record<Provider, string> = {
  google: "Google Ads", meta: "Facebook Ads", tiktok: "TikTok Ads", adsense: "Google AdSense",
};
export function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && providers.some(provider => provider === value);
}
export type ConnectionInfo = {
  provider: Provider; configured: boolean; connected: boolean; revision: number;
  selected: string | null; label: string | null; canSelect: boolean; setup?: string;
};
export type ProviderResult = {
  provider: Provider; label: string | null; error?: string;
  costs?: { currency: string; campaigns: CampaignStats[] };
  revenue?: { currency: string; earnings: number; clicks: number; impressions: number } | null;
};
export const periods = [7, 28, 90] as const;
export type PaidReport = { workspaceId: string; start: string; end: string; results: ProviderResult[] };
