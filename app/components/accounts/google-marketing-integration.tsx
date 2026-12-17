"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Button } from "@/app/components/ui/button";

type Failure = { error: string; code?: string; actionUrl?: string; actionLabel?: string };
type Connection = {
  workspaceId: string; connected: boolean; revision: number; ga4PropertyId: string | null; ga4PropertyName: string | null; searchConsoleSiteUrl: string | null;
  ga4Properties?: { id: string; name: string; accountName: string }[];
  searchConsoleSites?: { siteUrl: string; permissionLevel: string }[];
  discoveryErrors?: { ga4: Failure | null; searchConsole: Failure | null };
};
const oauthErrors: Record<string, string> = {
  STALE_SELECTION: "Conectarea Google a expirat sau a fost pornită din alt spațiu. Reia conectarea din clientul dorit.",
  ACCESS_DENIED: "Autorizarea Google nu a fost finalizată. Acordă permisiunile de citire pentru datele dorite.",
  TOKEN_EXPIRED: "Google nu a păstrat autorizarea offline. Reia conectarea și confirmă accesul.",
  NOT_CONFIGURED: "Conectarea Google trebuie configurată în aplicație și în Google Cloud.",
  UNAVAILABLE: "Conectarea Google nu a putut fi finalizată. Încearcă din nou.",
};
function ErrorMessage({ failure }: { failure: Failure }) {
  return <div role="alert" className="rounded-xl border border-state-error/20 bg-state-error/5 p-3 text-sm text-state-error">
    <p>{failure.error}</p>
    {failure.actionUrl && <a href={failure.actionUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block underline">{failure.actionLabel ?? "Verifică configurarea Google"} ↗</a>}
  </div>;
}

export function GoogleMarketingIntegration({ workspaceId, workspaceName, canManage }: { workspaceId: string; workspaceName: string; canManage: boolean }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [property, setProperty] = useState("");
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (discover = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setFailure(null);
    try {
      const params = new URLSearchParams({ workspaceId, ...(discover ? { discover: "1" } : {}) });
      const response = await fetch(`/api/integrations/google-marketing/selection?${params}`, { cache: "no-store", signal: controller.signal });
      const data = await response.json();
      if (!response.ok) { if (!controller.signal.aborted) setFailure(data); return; }
      if (controller.signal.aborted || data.workspaceId !== workspaceId) return;
      setConnection(data); setProperty(data.ga4PropertyId ?? ""); setSite(data.searchConsoleSiteUrl ?? "");
      setChoosing(discover && data.connected);
    } catch { if (!controller.signal.aborted) setFailure({ error: "Nu am putut încărca integrarea Google. Reîncearcă." }); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }, [workspaceId]);

  useEffect(() => {
    setConnection(null); setChoosing(false); setProperty(""); setSite(""); setNotice(""); setConfirmDisconnect(false);
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("googleMarketingError");
    void load(canManage && params.get("googleMarketing") === "select").then(() => {
      if (oauthError && !request.current?.signal.aborted) setFailure({ error: oauthErrors[oauthError] ?? oauthErrors.UNAVAILABLE });
    });
    return () => request.current?.abort();
  }, [workspaceId, canManage, load]);

  async function mutate(action: "selection" | "disconnect") {
    if (!connection || connection.workspaceId !== workspaceId) return;
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setFailure(null); setNotice("");
    try {
      const response = await fetch(`/api/integrations/google-marketing/${action}`, { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId, revision: connection.revision,
          ...(action === "selection" ? { ga4PropertyId: property || null, searchConsoleSiteUrl: site || null } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) { if (!controller.signal.aborted) setFailure(data); return; }
      if (controller.signal.aborted || data.workspaceId !== workspaceId) return;
      setNotice(action === "selection" ? `Proprietățile Google au fost salvate pentru ${workspaceName}.` : `Google a fost deconectat din ${workspaceName}.`);
      setConfirmDisconnect(false); await load(false);
    } catch { if (!controller.signal.aborted) setFailure({ error: "Modificarea nu a putut fi salvată. Reîncearcă." }); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const visible = connection?.workspaceId === workspaceId ? connection : null;
  const inputClass = "w-full rounded-xl border border-ink-600 bg-ink-900 px-3 py-2.5 text-sm text-mist-100 focus:border-signal focus:outline-none";
  return <section aria-labelledby="google-marketing-title" className="glass-card space-y-4 rounded-2xl p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 id="google-marketing-title" className="font-display text-base font-semibold text-mist-100">Google Analytics 4 & Search Console</h2>
        <p className="mt-1 text-sm text-mist-500">Traficul site-ului și căutările Google pentru <strong className="text-mist-100">{workspaceName}</strong>.</p>
        <p className="mt-1 text-xs text-mist-500">Conectare cu acces de citire. Alegi separat proprietatea GA4 și site-ul acestui client.</p>
      </div>
      {canManage && <div className="flex flex-wrap gap-2">
        <a href={`/api/integrations/google-marketing/connect?${new URLSearchParams({ workspaceId })}`} className="inline-flex items-center rounded-xl bg-signal px-4 py-2.5 text-sm font-medium text-white hover:bg-signal-bright">{visible?.connected ? "Reconectează Google" : "Conectează Google"}</a>
        {visible?.connected && <Button variant="secondary" disabled={busy} onClick={() => void load(true)}>Alege proprietățile</Button>}
      </div>}
    </div>
    {busy && <p role="status" className="text-sm text-mist-500">Se încarcă datele Google…</p>}
    {failure && <ErrorMessage failure={failure} />}
    {notice && <p role="status" className="text-sm text-state-success">{notice}</p>}
    {visible && <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex items-start gap-3 rounded-xl border border-ink-700 bg-ink-900/50 p-3"><a href="https://analytics.google.com/" target="_blank" rel="noreferrer" aria-label="Deschide Google Analytics" className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"><Image src="/brand/integrations/google-analytics.svg" alt="Google Analytics" width={28} height={28} unoptimized /></a><div className="min-w-0"><p className="text-xs text-mist-500">Proprietate GA4</p><p className="mt-1 break-words text-sm text-mist-100">{visible.ga4PropertyName ? `${visible.ga4PropertyName} · ${visible.ga4PropertyId}` : "Nicio proprietate selectată"}</p></div></div>
      <div className="flex items-start gap-3 rounded-xl border border-ink-700 bg-ink-900/50 p-3"><a href="https://search.google.com/search-console" target="_blank" rel="noreferrer" aria-label="Deschide Google Search Console" className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"><Image src="/brand/integrations/google-search-console.png" alt="Google Search Console" width={28} height={28} unoptimized /></a><div className="min-w-0"><p className="text-xs text-mist-500">Site Search Console</p><p className="mt-1 break-all text-sm text-mist-100">{visible.searchConsoleSiteUrl ?? "Niciun site selectat"}</p></div></div>
    </div>}
    {!canManage && <p className="text-xs text-mist-500">Proprietarul spațiului poate conecta Google și alege proprietățile clientului.</p>}
    {choosing && visible?.connected && <form className="space-y-4 rounded-xl border border-signal/20 bg-signal/5 p-4" onSubmit={event => { event.preventDefault(); void mutate("selection"); }}>
      <h3 className="text-sm font-semibold text-mist-100">Proprietățile pentru {workspaceName}</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2"><label htmlFor="google-ga4-property" className="text-xs font-medium text-mist-100">Google Analytics 4</label>
          <select id="google-ga4-property" value={property} onChange={event => setProperty(event.target.value)} disabled={busy || Boolean(visible.discoveryErrors?.ga4)} className={inputClass}>
            <option value="">Fără GA4</option>
            {visible.ga4Properties?.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}{p.accountName ? ` · ${p.accountName}` : ""}</option>)}
          </select>
          {visible.discoveryErrors?.ga4 ? <ErrorMessage failure={visible.discoveryErrors.ga4} /> : !visible.ga4Properties?.length && <p className="text-xs text-mist-500">Acest cont Google nu are proprietăți GA4 accesibile.</p>}
        </div>
        <div className="space-y-2"><label htmlFor="google-search-console-site" className="text-xs font-medium text-mist-100">Google Search Console</label>
          <select id="google-search-console-site" value={site} onChange={event => setSite(event.target.value)} disabled={busy || Boolean(visible.discoveryErrors?.searchConsole)} className={inputClass}>
            <option value="">Fără Search Console</option>
            {visible.searchConsoleSites?.map(s => <option key={s.siteUrl} value={s.siteUrl}>{s.siteUrl}</option>)}
          </select>
          {visible.discoveryErrors?.searchConsole ? <ErrorMessage failure={visible.discoveryErrors.searchConsole} /> : !visible.searchConsoleSites?.length && <p className="text-xs text-mist-500">Acest cont Google nu are site-uri Search Console verificate și accesibile.</p>}
        </div>
      </div>
      <p className="text-xs text-mist-500">Selectează doar proprietățile care aparțin clientului {workspaceName}. Lista poate include și alte afaceri administrate de același cont Google.</p>
      <div className="flex flex-wrap gap-2"><Button type="submit" loading={busy} disabled={!property && !site}>Salvează pentru {workspaceName}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => setChoosing(false)}>Închide</Button></div>
    </form>}
    {canManage && visible?.connected && <div className="border-t border-ink-700 pt-3">
      {confirmDisconnect ? <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-mist-500">Deconectezi datele Google din {workspaceName}?</p><Button variant="danger" disabled={busy} onClick={() => void mutate("disconnect")}>Confirmă deconectarea</Button><Button variant="ghost" disabled={busy} onClick={() => setConfirmDisconnect(false)}>Anulează</Button></div>
        : <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDisconnect(true)}>Deconectează din acest spațiu</Button>}
    </div>}
  </section>;
}
