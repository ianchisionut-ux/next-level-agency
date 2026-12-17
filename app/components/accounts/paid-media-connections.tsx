"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/app/components/ui/button";
import { useDashboardAnchor } from "@/app/components/ui/use-dashboard-anchor";
import { PaidBrand } from "@/app/components/analytics/paid-brand";
import { names, type ConnectionInfo, type Provider } from "@/lib/paid-media/catalog";
import type { AdAccount } from "@/lib/paid-media/types";

const endpoint = "/api/integrations/paid-media";
type Action = "connect" | "discover" | "select" | "disconnect";
type Chooser = { provider: Provider; choices: AdAccount[] };
const details = {
  google: "Cheltuielile campaniilor Google Ads, inclusiv din conturi de manager.",
  meta: "Cheltuieli și rezultate pe campanie pentru contul publicitar Meta.",
  tiktok: "Costurile și rezultatele reclamelor din TikTok Ads Manager.",
  adsense: "Venituri estimate din reclamele afișate pe un site ales de tine.",
};

export function PaidMediaConnections({ workspaceId, name, canManage, returning, authorizationError }: {
  workspaceId: string; name: string; canManage: boolean; returning?: string; authorizationError: string;
}) {
  const [connections, setConnections] = useState<ConnectionInfo[]>([]);
  const [chooser, setChooser] = useState<Chooser | null>(null);
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retryDiscovery, setRetryDiscovery] = useState<ConnectionInfo | null>(null);
  const [notice, setNotice] = useState(authorizationError);
  const [feedback, setFeedback] = useState("");
  const [confirm, setConfirm] = useState<Provider | null>(null);
  const request = useRef<AbortController | null>(null);
  useDashboardAnchor("publicitate", connections.length > 0 || !!error);

  const run = useCallback(async (action?: Action, item?: ConnectionInfo, accountId?: string) => {
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    setBusy(true); setError(""); setFeedback(""); setConfirm(null);
    setRetryDiscovery(null);
    if (action) setNotice("");
    if (!action || action !== "select") setChooser(null);
    try {
      const result = await fetch(action ? endpoint : endpoint + "?" + new URLSearchParams({ workspaceId }), {
        method: action ? "POST" : "GET", signal: ctrl.signal, cache: "no-store",
        ...(action && { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, workspaceId, provider: item?.provider, revision: item?.revision, accountId }) }),
      });
      const data = await result.json();
      if (ctrl.signal.aborted) return;
      if (!result.ok) {
        if (action === "discover" && item && result.status !== 409) setRetryDiscovery(item);
        setError(data.error || "Nu am putut accesa integrările.");
        return;
      }
      if (data.workspaceId !== workspaceId) throw new Error();
      if (action === "connect") { window.location.assign(data.url); return; }
      const updated: ConnectionInfo[] = data.connections;
      setConnections(updated);
      if (action === "discover" && item) {
        setChooser({ provider: item.provider, choices: data.choices });
        setAccount(item.selected ?? "");
      } else if (item) {
        setChooser(null);
        setFeedback(names[item.provider] + (action === "select" ? " · Selecția a fost salvată pentru " : " · Conectarea a fost eliminată pentru ") + name + ".");
      } else if (!authorizationError) {
        const opened = updated.find(row => row.provider === returning && row.canSelect && !row.selected);
        if (opened) { void run("discover", opened); return; }
      }
    } catch {
      if (!ctrl.signal.aborted) {
        if (action === "discover" && item) setRetryDiscovery(item);
        setError("Nu am putut accesa integrările. Încearcă din nou.");
      }
    }
    finally { if (!ctrl.signal.aborted) setBusy(false); }
  }, [workspaceId, returning, authorizationError, name]);

  useEffect(() => {
    void run();
    return () => request.current?.abort();
  }, [run]);

  return <section id="publicitate" aria-labelledby="paid-title" className="scroll-mt-6 rounded-2xl border border-ink-700 bg-ink-800 shadow-card">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-700 p-4 sm:p-5">
      <div>
        <h2 id="paid-title">Publicitate și monetizare</h2>
        <p className="mt-1 text-xs text-mist-500">Alege câte o sursă pentru {name}. NextLevel citește rapoarte și nu modifică reclamele sau bugetele.</p>
      </div>
      <Link href="/dashboard/campaigns/paid" className="text-sm font-bold text-signal">Vezi rapoartele →</Link>
    </div>
    {notice && <div role="alert" className="m-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950">
      {notice} <button type="button" className="font-semibold underline" onClick={() => setNotice("")}>Închide</button>
    </div>}
    {error && <div role="alert" className="m-4 text-sm text-state-error">{error}{" "}
      <button type="button" className="underline" disabled={busy}
        onClick={() => void (retryDiscovery ? run("discover", retryDiscovery) : run())}>
        {retryDiscovery ? "Reîncarcă lista din " + names[retryDiscovery.provider] : "Reîncarcă"}
      </button>
    </div>}
    {feedback && <p role="status" className="m-4 text-sm text-state-success">{feedback}</p>}
    {busy && <p role="status" className="m-4 text-sm text-mist-500">Verificăm accesul…</p>}
    {!canManage && <p className="m-4 text-xs text-mist-500">Proprietarul spațiului gestionează conectările.</p>}
    <div className="divide-y divide-ink-700" aria-busy={busy}>
      {connections.map(item => {
        const { provider, selected, configured, connected, canSelect } = item;
        const revenue = provider === "adsense";
        const editing = chooser?.provider === provider;
        return <article key={provider} className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex flex-wrap items-center gap-2"><PaidBrand provider={provider} />
              <span className={`text-xs font-medium ${!configured ? "text-state-warning" : selected ? "text-state-success" : "text-mist-500"}`}>
                {!configured ? "Necesită configurare" : selected ? "Conectat" : connected ? "Alege sursa" : "Neconectat"}
              </span>
            </h3>
            {canManage && !editing && <div className="flex flex-wrap gap-2">
              {configured && canSelect && <Button disabled={busy} onClick={() => void run("discover", item)}>
                {selected ? "Schimbă sursa" : revenue ? "Alege site-ul" : "Alege contul"}
              </Button>}
              {configured && <Button disabled={busy} variant={canSelect ? "secondary" : "primary"} onClick={() => void run("connect", item)}>
                {connected ? "Reconectează" : "Conectează"} {names[provider]}
              </Button>}
              {connected && <Button variant="ghost" disabled={busy} onClick={() => setConfirm(provider)}>Deconectează</Button>}
            </div>}
          </div>
          <p className="text-sm text-mist-500">{item.label && <strong className="mr-2 break-all text-mist-100">{item.label}</strong>}{details[provider]}</p>
          {item.setup && <p className="text-xs text-state-warning">{item.setup}</p>}
          {canManage && provider === "google" && configured && <p className="text-xs text-mist-500">Google solicită accesul general la Ads. Pentru acces limitat, alege un utilizator cu rol de citire.</p>}
          {editing && <div className="space-y-3 rounded-xl border border-ink-700 bg-ink-900 p-3">
            {chooser.choices.length ? <label className="block text-sm font-bold">
              {revenue ? "Site-ul AdSense" : "Contul publicitar"} pentru {name}
              <select value={account} onChange={event => setAccount(event.target.value)} className="mt-2 block w-full rounded-lg border border-ink-600 bg-white px-2 py-3">
                <option value="">Alege din listă</option>
                {chooser.choices.map(option => <option key={option.id} value={option.id}>{option.name}{provider === "meta" || provider === "tiktok" ? " · " + option.id : ""}{option.currency && " · " + option.currency}</option>)}
              </select>
            </label> : <p className="text-sm">Nu există {revenue ? "site-uri" : "conturi publicitare"} accesibile. Verifică permisiunile din {names[provider]}.</p>}
            <p className="text-xs text-mist-500">Membrii spațiului {name} vor vedea raportul sursei selectate.</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !chooser.choices.some(c => c.id === account)} onClick={() => void run("select", item, account)}>Salvează selecția</Button>
              <Button variant="secondary" disabled={busy} onClick={() => setChooser(null)}>Renunță</Button>
            </div>
          </div>}
          {confirm === provider && <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm">Elimini accesul {names[provider]} din {name}?</p>
            <Button variant="danger" onClick={() => void run("disconnect", item)}>Da, deconectează</Button>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Renunță</Button>
          </div>}
        </article>;
      })}
    </div>
  </section>;
}
