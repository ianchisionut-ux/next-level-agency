"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { Button } from "@/app/components/ui/button";
import { useDashboardAnchor } from "@/app/components/ui/use-dashboard-anchor";
import { Activity, BarChart3, CalendarDays, Eye, FileText, Gauge, Globe2, MousePointerClick, RefreshCw, Target, TrendingUp, Users, type LucideIcon } from "lucide-react";

type Failure = { status: "error"; error: string; code?: string; actionUrl?: string; actionLabel?: string };
type Section<T> = { status: "not_selected" } | Failure | { status: "ready"; data: T };
type GA4 = { noData: boolean; users: number; sessions: number; pageViews: number; keyEvents: number; timeZone: string | null; thresholding: boolean; topPages: { page: string; views: number; users: number }[] };
type SearchRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
type GSC = { noData: boolean; clicks: number; impressions: number; ctr: number; position: number | null; startDate: string; endDate: string; topQueries: SearchRow[]; topPages: SearchRow[] };
type Reports = { workspaceId: string; connected: boolean; ga4PropertyName: string | null; ga4PropertyId: string | null; searchConsoleSiteUrl: string | null; ga4?: Section<GA4>; searchConsole?: Section<GSC> };
const integer = (value: number) => value.toLocaleString("ro-RO", { maximumFractionDigits: 0 });
const percent = (value: number) => (value * 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 }) + "%";
type MetricTone = "signal" | "success" | "warning" | "teal" | "violet";
function Metrics({ items }: { items: [string, string, LucideIcon, MetricTone][] }) {
  return <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">{items.map(([label, value, Icon, tone]) => <div key={label} data-tone={tone} className="signal-metric"><dt><Icon size={15} aria-hidden="true" />{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function PerformanceBars({ title, description, rows, tone }: { title: string; description: string; rows: { label: string; value: number }[]; tone: MetricTone }) {
  const figure = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = figure.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } }, { rootMargin: "40px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const topRows = [...rows].sort((a, b) => b.value - a.value).slice(0, 5);
  const maximum = Math.max(1, ...topRows.map(row => row.value));
  return <figure ref={figure} data-tone={tone} data-visible={visible} className="signal-bar-chart" aria-label={`${title}. ${description}`}>
    <figcaption className="mb-4"><h4 className="flex items-center gap-2 text-sm font-semibold"><BarChart3 size={17} aria-hidden="true" />{title}</h4><p className="mt-1 text-xs text-mist-500">{description}</p></figcaption>
    <ol className="space-y-3">{topRows.map((row, index) => <li key={row.label}>
      <div className="mb-1.5 flex min-w-0 items-center justify-between gap-4 text-xs"><span className="min-w-0 truncate text-mist-300" title={row.label}>{row.label}</span><strong className="shrink-0 tabular-nums text-mist-100">{integer(row.value)}</strong></div>
      <div className="signal-bar-track" aria-hidden="true"><div className="signal-bar-fill motion-reduce:animate-none" style={{ width: `${row.value / maximum * 100}%`, animationDelay: `${index * 45}ms` }} /></div>
    </li>)}</ol>
  </figure>;
}
function SectionFailure({ value, service }: { value?: Section<unknown>; service: string }) {
  if (value?.status === "error") return <div role="alert" className="rounded-xl border border-state-error/20 bg-state-error/5 p-3 text-sm text-state-error"><p>{value.error}</p>{value.actionUrl && <a href={value.actionUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block underline">{value.actionLabel} ↗</a>}</div>;
  return <p className="text-sm text-mist-500">Alege {service} pentru acest client din <Link href="/dashboard/accounts" className="text-signal underline">Conturi conectate</Link>.</p>;
}
function SearchTable({ rows, page = false }: { rows: SearchRow[]; page?: boolean }) {
  return <div className="signal-table-scroll signal-search-table">
    <table className="signal-data-table text-left" aria-label={page ? "Pagini în căutările Google" : "Cuvinte cheie din Search Console"}>
      <thead><tr>
        <th scope="col">{page ? "Pagină" : "Cuvânt cheie"}</th><th scope="col">Clickuri</th><th scope="col">Afișări</th>
        <th scope="col">CTR</th><th scope="col">Poziție medie</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.key}>
        <td className="max-w-[360px]">{row.key}</td>
        <td><span aria-hidden="true">Clickuri</span>{integer(row.clicks)}</td>
        <td><span aria-hidden="true">Afișări</span>{integer(row.impressions)}</td>
        <td><span aria-hidden="true">CTR</span>{percent(row.ctr)}</td>
        <td><span aria-hidden="true">Poziție</span>{row.position > 0 ? row.position.toLocaleString("ro-RO", { maximumFractionDigits: 1 }) : "—"}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

// The overview and the keyword table must always describe the same client, site and period.
function useGoogleReports(workspaceId: string, workspaceName: string) {
  const [reports, setReports] = useState<Reports | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [days, setDays] = useState("28");
  useEffect(() => {
    const controller = new AbortController();
    setReports(null); setFailure(null); setLoading(true);
    void (async () => {
      try {
        const response = await fetch(`/api/integrations/google-marketing/reports?${new URLSearchParams({ workspaceId, days })}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) { setFailure({ status: "error", ...data }); return; }
        if (data.workspaceId !== workspaceId) throw new Error("Workspace mismatch");
        setReports(data);
      } catch { if (!controller.signal.aborted) setFailure({ status: "error", error: "Rapoartele Google nu au putut fi încărcate. Reîncearcă." }); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [workspaceId, days, attempt]);
  const current = reports?.workspaceId === workspaceId ? reports : null;
  const ga4 = current?.ga4?.status === "ready" ? current.ga4.data : null;
  const gsc = current?.searchConsole?.status === "ready" ? current.searchConsole.data : null;
  return { workspaceName, current, ga4, gsc, loading, failure, days, setDays, refresh: () => setAttempt(value => value + 1) };
}

const ReportsContext = createContext<ReturnType<typeof useGoogleReports> | null>(null);

export function GoogleMarketingProvider({ workspaceId, workspaceName, children }: { workspaceId: string; workspaceName: string; children: ReactNode }) {
  const value = useGoogleReports(workspaceId, workspaceName);
  return <ReportsContext.Provider value={value}>{children}</ReportsContext.Provider>;
}

function useCurrentReports() {
  const reports = useContext(ReportsContext);
  if (!reports) throw new Error("GoogleMarketingProvider required");
  return reports;
}

function ReportControls() {
  const { days, setDays, loading, refresh } = useCurrentReports();
  return <div className="flex flex-wrap items-center gap-2">
    <select aria-label="Perioada pentru Analytics și Search Console" className="rounded-lg border border-ink-600 bg-white px-2 py-2 text-xs" value={days}
      disabled={loading} onChange={event => setDays(event.target.value)}>
      <option value="7">Ultimele 7 zile</option>
      <option value="28">Ultimele 28 de zile</option>
      <option value="90">Ultimele 90 de zile</option>
    </select>
    <Button variant="secondary" size="sm" icon={<RefreshCw size={13} aria-hidden="true" />} disabled={loading} onClick={refresh}>Actualizează</Button>
  </div>;
}

export function GoogleMarketingPanel() {
  const { workspaceName, current, loading, failure, ga4, gsc } = useCurrentReports();
  return <section aria-labelledby="google-marketing-reports-title" className="signal-marketing-panel glass-card rounded-2xl">
    <div className="signal-panel-heading flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><Globe2 size={21} className="mt-0.5 shrink-0 text-signal" aria-hidden="true" /><div><h2 id="google-marketing-reports-title" className="text-base font-bold">Site & căutări Google · {workspaceName}</h2><p className="mt-1 flex items-center gap-1.5 text-xs text-mist-500"><CalendarDays size={13} className="shrink-0" aria-hidden="true" />Zile încheiate · Google Analytics și Search Console</p></div></div><ReportControls /></div>
    {loading && <p role="status" className="signal-panel-state text-sm text-mist-500">Se încarcă rapoartele Google…</p>}
    {failure && <div className="signal-panel-state"><SectionFailure value={failure} service="proprietățile Google" /></div>}
    {!loading && current && !current.connected && <p className="signal-panel-state text-sm text-mist-500">Conectează GA4 și Search Console pentru {workspaceName} din <Link href="/dashboard/accounts" className="text-signal underline">Conturi conectate</Link>.</p>}
    {current?.connected && <>
      <div data-service="ga4" className="signal-service space-y-4"><div className="signal-service-heading"><a href="https://analytics.google.com/" target="_blank" rel="noreferrer" className="signal-service-icon focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal" aria-label="Deschide Google Analytics"><Image src="/brand/integrations/google-analytics.svg" alt="Google Analytics" width={30} height={30} unoptimized /></a><div><h3 className="font-bold">Google Analytics 4</h3><p className="signal-property mt-1">{current.ga4PropertyName ?? current.ga4PropertyId ?? "Nicio proprietate selectată"}</p></div></div>
        {ga4 ? <><Metrics items={[["Utilizatori", integer(ga4.users), Users, "signal"], ["Sesiuni", integer(ga4.sessions), Activity, "teal"], ["Vizualizări de pagină", integer(ga4.pageViews), Eye, "warning"], ["Evenimente cheie", integer(ga4.keyEvents), Target, "violet"]]} />
          <p className="signal-data-note text-xs text-mist-500">Evenimentele cheie sunt cele marcate în GA4. Pentru măsurarea cererilor sau înscrierilor, configurează aceste evenimente pe site și în GA4.{ga4.timeZone ? ` Fusul proprietății: ${ga4.timeZone}.` : ""}{ga4.thresholding ? " Google aplică praguri de confidențialitate acestui raport." : ""}</p>
          {ga4.noData && <p className="text-sm text-mist-500">GA4 nu a returnat date pentru perioada cerută. Verifică instalarea tagului și proprietatea selectată.</p>}
          {ga4.topPages.length > 0 && <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] xl:items-start"><PerformanceBars title="Paginile care atrag atenția" description="Primele 5 pagini după vizualizări · perioada raportului" rows={ga4.topPages.map(row => ({ label: row.page, value: row.views }))} tone="warning" /><div className="signal-table-group min-w-0"><h4><FileText size={14} aria-hidden="true" />Top 10 pagini · GA4</h4><div className="signal-table-scroll"><table className="signal-data-table text-left"><thead><tr><th>Pagină</th><th>Vizualizări</th><th>Utilizatori</th></tr></thead><tbody>{ga4.topPages.map(row => <tr key={row.page}><td className="max-w-[500px]">{row.page}</td><td>{integer(row.views)}</td><td>{integer(row.users)}</td></tr>)}</tbody></table></div></div></div>}
        </> : <SectionFailure value={current.ga4} service="o proprietate GA4" />}
      </div>
      <div data-service="search" className="signal-service space-y-4"><div className="signal-service-heading"><a href="https://search.google.com/search-console" target="_blank" rel="noreferrer" className="signal-service-icon focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal" aria-label="Deschide Google Search Console"><Image src="/brand/integrations/google-search-console.png" alt="Google Search Console" width={30} height={30} unoptimized /></a><div><h3 className="font-bold">Google Search Console</h3><p className="signal-property mt-1">{current.searchConsoleSiteUrl ?? "Niciun site selectat"}</p></div></div>
        {gsc ? <><Metrics items={[["Afișări în căutare", integer(gsc.impressions), Eye, "signal"], ["Clickuri organice", integer(gsc.clicks), MousePointerClick, "teal"], ["CTR", percent(gsc.ctr), TrendingUp, "violet"], ["Poziție medie", gsc.position === null ? "—" : gsc.position.toLocaleString("ro-RO", { maximumFractionDigits: 1 }), Gauge, "warning"]]} />
          <p className="signal-data-note text-xs text-mist-500">{gsc.startDate} – {gsc.endDate} · ora Pacificului. Google poate publica datele finale cu întârziere și ascunde unele căutări pentru confidențialitate.</p>
          {gsc.noData && <p className="text-sm text-mist-500">Search Console nu a returnat date în această perioadă. Verifică site-ul selectat și dacă apare în căutări.</p>}
          {gsc.topQueries.length > 0 && <PerformanceBars title="Căutările care aduc vizitatori" description="Primele 5 căutări după clickuri organice · perioada raportului" rows={gsc.topQueries.map(row => ({ label: row.key, value: row.clicks }))} tone="teal" />}
          {gsc.topQueries.length > 0 && <details>
            <summary className="cursor-pointer text-sm font-semibold">Top 10 căutări</summary>
            <div className="mt-3"><SearchTable rows={gsc.topQueries.slice(0, 10)} /></div>
          </details>}
          <a href="#cuvinte-cheie" className="inline-block text-sm font-medium text-signal underline underline-offset-4">Vezi tabelul de cuvinte cheie ↓</a>
          {gsc.topPages.length > 0 && <div className="signal-table-group"><h4>Top 10 pagini · căutare</h4><SearchTable rows={gsc.topPages} page /></div>}
        </> : <SectionFailure value={current.searchConsole} service="un site Search Console" />}
      </div>
    </>}
  </section>;
}

function KeywordRows({ rows }: { rows: SearchRow[] }) {
  const [filter, setFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const pageSize = 10;
  const term = filter.trim().toLocaleLowerCase("ro-RO");
  const filtered = rows.filter(row => row.key.toLocaleLowerCase("ro-RO").includes(term));
  const visible = filtered.slice(offset, offset + pageSize);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-mist-500">Până la 100 de căutări, ordonate după numărul de clickuri organice.</p>
      <input type="search" aria-label="Filtrează cuvintele cheie" placeholder="Filtrează cuvintele cheie" value={filter}
        onChange={event => { setFilter(event.target.value); setOffset(0); }}
        className="w-full rounded-lg border border-ink-600 px-3 py-2 text-sm sm:w-64" />
    </div>
    {visible.length > 0 && <SearchTable rows={visible} />}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-xs tabular-nums text-mist-500">
        {visible.length ? `${offset + 1}–${offset + visible.length} din ${filtered.length}` : "Nu am găsit cuvinte cheie pentru acest filtru."}
      </p>
      {filtered.length > pageSize && <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Înapoi</Button>
        <Button size="sm" variant="secondary" disabled={offset + pageSize >= filtered.length} onClick={() => setOffset(offset + pageSize)}>Înainte</Button>
      </div>}
    </div>
  </div>;
}

export function SearchConsoleKeywords() {
  const { workspaceName, current, loading, failure, gsc } = useCurrentReports();
  useDashboardAnchor("cuvinte-cheie", !loading);
  return <section id="cuvinte-cheie" aria-labelledby="keywords-title" className="min-w-0 scroll-mt-6 rounded-2xl border border-ink-700 bg-ink-800 shadow-card">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-700 px-5 py-4">
      <div className="min-w-0">
        <h2 id="keywords-title" className="font-display text-base font-semibold">Cuvinte cheie urmărite</h2>
        <p className="mt-0.5 text-xs text-mist-500 [overflow-wrap:anywhere]">
          Google Search Console · {current?.searchConsoleSiteUrl ?? workspaceName}
          {gsc && ` · ${gsc.startDate} – ${gsc.endDate} (ora Pacificului)`}
        </p>
      </div>
      <ReportControls />
    </div>
    <div className="p-5 text-sm text-mist-500">
      {loading ? <p role="status">Se încarcă termenii de căutare…</p>
        : failure ? <SectionFailure value={failure} service="un site Search Console" />
        : !current?.connected ? <p>Conectează Google Search Console pentru {workspaceName} din <Link href="/dashboard/accounts" className="text-signal underline">Conturi conectate</Link>.</p>
        : !gsc ? <SectionFailure value={current.searchConsole} service="un site Search Console" />
        : gsc.topQueries.length > 0 ? <KeywordRows rows={gsc.topQueries} />
        : gsc.noData || !gsc.impressions ? <p>Site-ul este conectat. Google nu a raportat afișări pentru această perioadă. Datele recente pot apărea cu întârziere. Încearcă o perioadă mai lungă.</p>
        : <p>Site-ul are afișări, dar Google nu a furnizat termenii de căutare pentru această perioadă. Unele căutări sunt anonimizate.</p>}
    </div>
  </section>;
}
