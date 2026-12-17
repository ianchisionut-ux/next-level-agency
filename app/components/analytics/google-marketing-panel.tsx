"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Button } from "@/app/components/ui/button";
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
function SearchTable({ title, rows, page = false }: { title: string; rows: SearchRow[]; page?: boolean }) {
  return <div className="signal-table-group"><h4>{title}</h4>{rows.length ? <div className="signal-table-scroll"><table className="signal-data-table text-left"><thead><tr><th>{page ? "Pagină" : "Căutare"}</th><th>Clickuri</th><th>Afișări</th><th>CTR</th><th>Poziție</th></tr></thead><tbody>{rows.map(row => <tr key={row.key}><td className="max-w-[360px]">{row.key}</td><td>{integer(row.clicks)}</td><td>{integer(row.impressions)}</td><td>{percent(row.ctr)}</td><td>{row.position.toLocaleString("ro-RO", { maximumFractionDigits: 1 })}</td></tr>)}</tbody></table></div> : <p className="text-xs text-mist-500">Google nu a returnat rânduri pentru această perioadă.</p>}</div>;
}

export function GoogleMarketingPanel({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const [reports, setReports] = useState<Reports | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setReports(null); setFailure(null); setLoading(true);
    void (async () => {
      try {
        const response = await fetch(`/api/integrations/google-marketing/reports?${new URLSearchParams({ workspaceId })}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) { setFailure({ status: "error", ...data }); return; }
        if (data.workspaceId === workspaceId) setReports(data);
      } catch { if (!controller.signal.aborted) setFailure({ status: "error", error: "Rapoartele Google nu au putut fi încărcate. Reîncearcă." }); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [workspaceId, attempt]);
  const current = reports?.workspaceId === workspaceId ? reports : null;
  const ga4 = current?.ga4?.status === "ready" ? current.ga4.data : null;
  const gsc = current?.searchConsole?.status === "ready" ? current.searchConsole.data : null;
  return <section aria-labelledby="google-marketing-reports-title" className="signal-marketing-panel glass-card rounded-2xl">
    <div className="signal-panel-heading flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><Globe2 size={21} className="mt-0.5 shrink-0 text-signal" aria-hidden="true" /><div><h2 id="google-marketing-reports-title" className="text-base font-bold">Site & căutări Google · {workspaceName}</h2><p className="mt-1 flex items-center gap-1.5 text-xs text-mist-500"><CalendarDays size={13} className="shrink-0" aria-hidden="true" />Ultimele 28 de zile încheiate · proprietățile acestui client</p></div></div><Button variant="secondary" size="sm" icon={<RefreshCw size={13} aria-hidden="true" />} disabled={loading} onClick={() => setAttempt(value => value + 1)}>Actualizează</Button></div>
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
          <p className="signal-data-note text-xs text-mist-500">{gsc.startDate} – {gsc.endDate} · fus Pacific, folosit de Search Console. Cele mai recente zile pot avea întârziere; afișăm datele finalizate de Google. Căutările anonimizate pot lipsi din top.</p>
          {gsc.noData && <p className="text-sm text-mist-500">Search Console nu a returnat date în această perioadă. Verifică site-ul selectat și dacă apare în căutări.</p>}
          {gsc.topQueries.length > 0 && <PerformanceBars title="Căutările care aduc vizitatori" description="Primele 5 căutări după clickuri organice · perioada raportului" rows={gsc.topQueries.map(row => ({ label: row.key, value: row.clicks }))} tone="teal" />}
          <SearchTable title="Top 10 căutări" rows={gsc.topQueries} /><SearchTable title="Top 10 pagini · căutare" rows={gsc.topPages} page />
        </> : <SectionFailure value={current.searchConsole} service="un site Search Console" />}
      </div>
    </>}
  </section>;
}
