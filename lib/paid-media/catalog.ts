import type { CampaignStats } from "./types";

export const providers = ["google", "meta", "tiktok", "adsense"] as const;
export type Provider = (typeof providers)[number];
export const names: Record<Provider, string> = {
  google: "Google Ads", meta: "Facebook Ads", tiktok: "TikTok Ads", adsense: "Google AdSense",
};
export function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && providers.some(provider => provider === value);
}

export function paidAuthorizationError(code: unknown) {
  switch (code) {
    case "meta-ads-read":
      return "Facebook Ads nu a acordat permisiunea de citire a reclamelor (ads_read). Administratorul aplicației Meta trebuie să verifice accesul la această permisiune în Marketing API. Apoi reia conectarea. Conturile pentru postări rămân neschimbate.";
    case "meta-denied":
      return "Autorizarea Facebook Ads a fost anulată sau refuzată. Pentru rapoarte, reia conectarea și acordă acces la citirea reclamelor.";
    case "meta-incomplete":
      return "Facebook Ads nu a returnat o autorizare completă. Dacă Meta a afișat „Invalid Scopes”, verifică permisiunea ads_read în aplicația Meta înainte să reiei conectarea.";
    case "1":
      return "Autorizarea nu a putut fi verificată. Reia conectarea din spațiul de lucru dorit.";
    default:
      return "";
  }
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
