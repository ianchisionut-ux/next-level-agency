"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/app/components/ui/button";

type Failure = { status: "error"; error: string; code?: string; actionUrl?: string; actionLabel?: string };
type Section<T> = { status: "not_selected" } | Failure | { status: "ready"; data: T };
type GA4 = { noData: boolean; users: number; sessions: number; pageViews: number; keyEvents: number; timeZone: string | null; thresholding: boolean; topPages: { page: string; views: number; users: number }[] };
type SearchRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
type GSC = { noData: boolean; clicks: number; impressions: number; ctr: number; position: number | null; startDate: string; endDate: string; topQueries: SearchRow[]; topPages: SearchRow[] };
type Reports = { workspaceId: string; connected: boolean; ga4PropertyName: string | null; ga4PropertyId: string | null; searchConsoleSiteUrl: string | null; ga4?: Section<GA4>; searchConsole?: Section<GSC> };
const integer = (value: number) => value.toLocaleString("ro-RO", { maximumFractionDigits: 0 });
const percent = (value: number) => (value * 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 }) + "%";
function Metrics({ items }: { items: [string, string][] }) {
  return <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">{items.map(([label, value]) => <div key={label} className="rounded-xl border border-ink-700 bg-ink-900/50 p-3"><dt className="text-xs text-mist-500">{label}</dt><dd className="mt-1 font-mono text-lg font-semibold text-mist-100">{value}</dd></div>)}</dl>;
}
function SectionFailure({ value, service }: { value?: Section<unknown>; service: string }) {
  if (value?.status === "error") return <div role="alert" className="rounded-xl border border-state-error/20 bg-state-error/5 p-3 text-sm text-state-error"><p>{value.error}</p>{value.actionUrl && <a href={value.actionUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block underline">{value.actionLabel} ↗</a>}</div>;
  return <p className="text-sm text-mist-500">Alege {service} pentru acest client din <Link href="/dashboard/accounts" className="text-signal underline">Conturi conectate</Link>.</p>;
}
function SearchTable({ title, rows, page = false }: { title: string; rows: SearchRow[]; page?: boolean }) {
  return <div><h4 className="mb-2 text-sm font-medium text-mist-100">{title}</h4>{rows.length ? <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="text-mist-500"><tr><th className="py-2 pr-3 font-medium">{page ? "Pagină" : "Căutare"}</th><th className="px-2 py-2 font-medium">Clickuri</th><th className="px-2 py-2 font-medium">Afișări</th><th className="px-2 py-2 font-medium">CTR</th><th className="py-2 pl-2 font-medium">Poziție</th></tr></thead><tbody className="text-mist-100">{rows.map(row => <tr key={row.key} className="border-t border-ink-700"><td className="max-w-[360px] break-words py-2 pr-3">{row.key}</td><td className="px-2 py-2 font-mono">{integer(row.clicks)}</td><td className="px-2 py-2 font-mono">{integer(row.impressions)}</td><td className="px-2 py-2 font-mono">{percent(row.ctr)}</td><td className="py-2 pl-2 font-mono">{row.position.toLocaleString("ro-RO", { maximumFractionDigits: 1 })}</td></tr>)}</tbody></table></div> : <p className="text-xs text-mist-500">Google nu a returnat rânduri pentru această perioadă.</p>}</div>;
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
  return <section aria-labelledby="google-marketing-reports-title" className="glass-card space-y-6 rounded-2xl p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="google-marketing-reports-title" className="font-display text-base font-semibold text-mist-100">Site & căutări Google · {workspaceName}</h2><p className="mt-1 text-xs text-mist-500">Ultimele 28 de zile încheiate. Datele provin din proprietățile alese pentru acest client.</p></div><Button variant="secondary" size="sm" disabled={loading} onClick={() => setAttempt(value => value + 1)}>Actualizează</Button></div>
    {loading && <p role="status" className="text-sm text-mist-500">Se încarcă rapoartele Google…</p>}
    {failure && <SectionFailure value={failure} service="proprietățile Google" />}
    {!loading && current && !current.connected && <p className="text-sm text-mist-500">Conectează GA4 și Search Console pentru {workspaceName} din <Link href="/dashboard/accounts" className="text-signal underline">Conturi conectate</Link>.</p>}
    {current?.connected && <>
      <div className="space-y-4"><div><h3 className="text-sm font-semibold text-mist-100">Google Analytics 4</h3><p className="mt-1 break-words text-xs text-mist-500">{current.ga4PropertyName ?? current.ga4PropertyId ?? "Nicio proprietate selectată"}</p></div>
        {ga4 ? <><Metrics items={[["Utilizatori", integer(ga4.users)], ["Sesiuni", integer(ga4.sessions)], ["Vizualizări de pagină", integer(ga4.pageViews)], ["Evenimente cheie", integer(ga4.keyEvents)]]} />
          <p className="text-xs text-mist-500">Evenimentele cheie sunt cele marcate în GA4. Pentru măsurarea cererilor sau înscrierilor, configurează aceste evenimente pe site și în GA4.{ga4.timeZone ? ` Fusul proprietății: ${ga4.timeZone}.` : ""}{ga4.thresholding ? " Google aplică praguri de confidențialitate acestui raport." : ""}</p>
          {ga4.noData && <p className="text-sm text-mist-500">GA4 nu a returnat date pentru perioada cerută. Verifică instalarea tagului și proprietatea selectată.</p>}
          {ga4.topPages.length > 0 && <div className="overflow-x-auto"><h4 className="mb-2 text-sm font-medium text-mist-100">Top 10 pagini · GA4</h4><table className="w-full text-left text-xs"><thead className="text-mist-500"><tr><th className="py-2 pr-3 font-medium">Pagină</th><th className="px-2 py-2 font-medium">Vizualizări</th><th className="py-2 pl-2 font-medium">Utilizatori</th></tr></thead><tbody>{ga4.topPages.map(row => <tr key={row.page} className="border-t border-ink-700 text-mist-100"><td className="max-w-[500px] break-all py-2 pr-3">{row.page}</td><td className="px-2 py-2 font-mono">{integer(row.views)}</td><td className="py-2 pl-2 font-mono">{integer(row.users)}</td></tr>)}</tbody></table></div>}
        </> : <SectionFailure value={current.ga4} service="o proprietate GA4" />}
      </div>
      <div className="space-y-4 border-t border-ink-700 pt-5"><div><h3 className="text-sm font-semibold text-mist-100">Google Search Console</h3><p className="mt-1 break-all text-xs text-mist-500">{current.searchConsoleSiteUrl ?? "Niciun site selectat"}</p></div>
        {gsc ? <><Metrics items={[["Afișări în căutare", integer(gsc.impressions)], ["Clickuri organice", integer(gsc.clicks)], ["CTR", percent(gsc.ctr)], ["Poziție medie", gsc.position === null ? "—" : gsc.position.toLocaleString("ro-RO", { maximumFractionDigits: 1 })]]} />
          <p className="text-xs text-mist-500">{gsc.startDate} – {gsc.endDate} · fus Pacific, folosit de Search Console. Cele mai recente zile pot avea întârziere; afișăm datele finalizate de Google. Căutările anonimizate pot lipsi din top.</p>
          {gsc.noData && <p className="text-sm text-mist-500">Search Console nu a returnat date în această perioadă. Verifică site-ul selectat și dacă apare în căutări.</p>}
          <SearchTable title="Top 10 căutări" rows={gsc.topQueries} /><SearchTable title="Top 10 pagini · căutare" rows={gsc.topPages} page />
        </> : <SectionFailure value={current.searchConsole} service="un site Search Console" />}
      </div>
    </>}
  </section>;
}
