"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { names, periods, type PaidReport, type ProviderResult } from "@/lib/paid-media/catalog";
import type { CampaignStats } from "@/lib/paid-media/types";
import { PaidBrand } from "./paid-brand";

const numeric = new Intl.NumberFormat("ro-RO");
const money = (value: number, currency: string) => new Intl.NumberFormat("ro-RO", { style: "currency", currency, currencyDisplay: "code" }).format(value);
const rate = (clicks: number, impressions: number) => impressions
  ? (clicks / impressions).toLocaleString("ro-RO", { style: "percent", maximumFractionDigits: 2 }) : "—";

function Metrics({ items }: { items: [string, string][] }) {
  return <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
    {items.map(([label, value]) => <div key={label} className="min-w-0">
      <dt className="text-xs text-mist-500">{label}</dt>
      <dd className="mt-1 text-base font-bold tabular-nums text-mist-100 [overflow-wrap:anywhere] sm:text-lg">{value}</dd>
    </div>)}
  </dl>;
}

function CampaignRows({ campaigns, currency }: { campaigns: CampaignStats[]; currency: string }) {
  const [query, setQuery] = useState("");
  const sorted = [...campaigns].sort((a, b) => b.spend - a.spend);
  const filtered = sorted.filter(row => row.name.toLocaleLowerCase("ro-RO").includes(query.trim().toLocaleLowerCase("ro-RO")));
  const totals = campaigns.reduce((sum, row) => ({
    micros: sum.micros + Math.round(row.spend * 1e6), clicks: sum.clicks + row.clicks, impressions: sum.impressions + row.impressions,
  }), { micros: 0, clicks: 0, impressions: 0 });
  if (!campaigns.length) return <p className="text-sm text-mist-500">Nu există campanii cu date în această perioadă.</p>;

  return <div className="space-y-4">
    <Metrics items={[["Cheltuieli", money(totals.micros / 1e6, currency)], ["Afișări", numeric.format(totals.impressions)],
      ["Clickuri", numeric.format(totals.clicks)], ["CTR", rate(totals.clicks, totals.impressions)]]} />
    {campaigns.length > 4 && <input type="search" aria-label="Caută o campanie" placeholder="Caută o campanie" value={query} onChange={event => setQuery(event.target.value)}
      className="w-full rounded-xl border border-ink-700 px-3 py-2 sm:max-w-sm" />}
    {!filtered.length && <p role="status">Nu există campanii care corespund căutării.</p>}
    <ul className="max-h-[34rem] divide-y divide-ink-700 overflow-y-auto">
      {filtered.map(row => <li key={row.id} className="grid items-center gap-2 border-t border-ink-700 py-3 lg:grid-cols-[minmax(0,1fr)_2fr] lg:gap-6">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-3 text-sm font-semibold">
            <span className="[overflow-wrap:anywhere]">{row.name}</span>
            <span className="shrink-0 tabular-nums text-signal">{money(row.spend, currency)}</span>
          </div>
          {sorted[0].spend > 0 && <div className="mt-2 h-1 rounded-full bg-ink-900" aria-hidden="true">
            <div className="h-full rounded-full bg-signal" style={{ width: Math.max(0, row.spend / sorted[0].spend * 100) + "%" }} />
          </div>}
        </div>
        <Metrics items={[["Afișări", numeric.format(row.impressions)], ["Clickuri", numeric.format(row.clicks)],
          ["CTR", rate(row.clicks, row.impressions)], ["Cost / click", row.clicks ? money(row.spend / row.clicks, currency) : "—"]]} />
      </li>)}
    </ul>
  </div>;
}

function Source({ result }: { result: ProviderResult }) {
  const { provider, label, error, costs, revenue } = result;
  return <article className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card">
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
      <h3><PaidBrand provider={provider} /></h3>
      {label && <p className="text-sm text-mist-500 [overflow-wrap:anywhere]">{label}</p>}
      {!label && !error && <Link href="/dashboard/accounts#publicitate" aria-label={"Conectează " + names[provider]} className="inline-flex min-h-11 items-center text-sm font-semibold text-signal">Alege sursa →</Link>}
    </div>
    {(error || label) && <div className="border-t border-ink-700 p-4 sm:p-5">
      {error ? <p role="alert" className="text-sm text-state-error">{error}</p>
        : costs ? <CampaignRows campaigns={costs.campaigns} currency={costs.currency} />
        : revenue ? <Metrics items={[["Venit estimat", money(revenue.earnings, revenue.currency)], ["Afișări", numeric.format(revenue.impressions)],
          ["Clickuri", numeric.format(revenue.clicks)], ["CTR", rate(revenue.clicks, revenue.impressions)]]} />
        : <p className="text-sm text-mist-500">AdSense nu a raportat date pentru site-ul ales în această perioadă.</p>}
    </div>}
  </article>;
}

export function PaidMediaReport({ workspaceId }: { workspaceId: string }) {
  const [days, setDays] = useState(28);
  const [reload, setReload] = useState(0);
  const [report, setReport] = useState<PaidReport | null>(null);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setReport(null); setFailure("");
    void (async () => {
      try {
        const query = new URLSearchParams({ workspaceId, view: "report", days: String(days) });
        const response = await fetch("/api/integrations/paid-media?" + query, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) { setFailure(data.error || "Nu am putut citi datele."); return; }
        if (data.workspaceId !== workspaceId) throw new Error();
        setReport(data);
      } catch {
        if (!controller.signal.aborted) setFailure("Raportul nu este disponibil. Încearcă din nou.");
      }
    })();
    return () => controller.abort();
  }, [workspaceId, days, reload]);

  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2" role="group" aria-label="Intervalul raportului">
        {periods.map(p => <button key={p} aria-pressed={p === days} onClick={() => setDays(p)}
          className={`min-h-11 rounded-xl border px-3 text-sm ${days === p ? "border-signal bg-signal text-white" : "border-ink-700 bg-white text-mist-300"}`}>{p} zile</button>)}
        <button className="grid size-11 place-items-center rounded-xl border border-ink-700 bg-white" aria-label="Reîncarcă raportul" onClick={() => setReload(n => n + 1)}><RefreshCw size={17} /></button>
      </div>
      {report && <p className="text-xs text-mist-500">{report.start} – {report.end} · fără ziua curentă, în fusul orar al fiecărui cont</p>}
    </div>
    {failure ? <p role="alert" className="text-state-error">{failure}</p> : !report ? <p role="status">Se încarcă rapoartele…</p> : <>
      <section className="space-y-3">
        <h2>Cheltuieli publicitare</h2>
        {report.results.filter(r => r.provider !== "adsense").map(r => <Source key={r.provider} result={r} />)}
      </section>
      <section className="space-y-3">
        <h2>Venituri din monetizare</h2>
        {report.results.filter(r => r.provider === "adsense").map(r => <Source key={r.provider} result={r} />)}
      </section>
    </>}
  </>;
}
