"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PlatformIcon } from "@/app/components/ui/platform-icon";
import { Button } from "@/app/components/ui/button";
import { PLATFORM_META, PlatformKey } from "@/lib/platform-meta";

export interface AccountRow {
  id: string;
  platform: PlatformKey;
  accountName: string;
  connectedAt: string;
  tokenExpiresAt: string | null;
  connectedElsewhere?: boolean;
  overview?: { followers: number | null; pictureUrl: string | null; extra?: string } | null;
}

const CONNECT_CONFIG: Record<
  PlatformKey,
  { available: boolean; href: string | null; note?: string }
> = {
  FACEBOOK: { available: false, href: null },
  INSTAGRAM: { available: false, href: null },
  TIKTOK: { available: true, href: "/api/accounts/connect/tiktok", note: "Necesită aplicație TikTok aprobată pentru Content Posting API" },
  GOOGLE_BUSINESS: { available: true, href: "/api/accounts/connect/google" },
};

type MetaSource = "oauth" | "portfolio";

type MetaAccount = {
  key: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  name: string;
  connectedHere: boolean;
  connectedElsewhere: boolean;
};

interface AccountsListProps {
  accounts: AccountRow[];
  workspaceId: string;
  workspaceName: string;
  canManageMeta: boolean;
  canOpenPortfolio: boolean;
  openMetaSelection: boolean;
}

export function AccountsList({
  accounts, workspaceId, workspaceName, canManageMeta, canOpenPortfolio, openMetaSelection,
}: AccountsListProps) {
  const router = useRouter();
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [source, setSource] = useState<MetaSource | null>(openMetaSelection ? "oauth" : null);
  const [requestNumber, setRequestNumber] = useState(0);
  const [candidates, setCandidates] = useState<MetaAccount[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [analyticsIncomplete, setAnalyticsIncomplete] = useState(false);

  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ workspaceId, source });

    async function loadAccounts() {
      try {
        const res = await fetch(`/api/accounts/sync-meta?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !Array.isArray(data?.accounts)) {
          throw new Error(data?.error || "Lista conturilor Meta este momentan indisponibilă.");
        }
        if (!controller.signal.aborted) setCandidates(data.accounts);
      } catch (err) {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : "Nu am putut încărca lista conturilor.");
        }
      }
    }

    void loadAccounts();
    return () => controller.abort();
  }, [source, workspaceId, requestNumber]);

  function loadSelection(nextSource: MetaSource) {
    setSource(nextSource);
    setCandidates(null);
    setSelected([]);
    setLoadError(null);
    setActionError(null);
    setNotice(null);
    setAnalyticsIncomplete(false);
    setRequestNumber((previous) => previous + 1);
  }

  function closeSelection() {
    setSource(null);
    setSelected([]);
    setCandidates(null);
    if (openMetaSelection) router.replace("/dashboard/accounts", { scroll: false });
  }

  async function connectSelection() {
    if (!source || selected.length === 0) return;
    setSaving(true);
    setActionError(null);
    try {
      const res = await fetch("/api/accounts/sync-meta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, source, accountKeys: selected }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.connected !== "number") {
        throw new Error(data?.error || "Nu am putut conecta selecția.");
      }
      setNotice(data.connected === 1
        ? `Un cont Meta a fost conectat în ${workspaceName}.`
        : `${data.connected} conturi Meta au fost conectate în ${workspaceName}.`);
      setAnalyticsIncomplete(Boolean(data.analyticsIncomplete));
      closeSelection();
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Nu am putut conecta selecția.");
    } finally {
      setSaving(false);
    }
  }

  async function disconnect(account: AccountRow) {
    if (account.connectedElsewhere && !window.confirm(
      `Deconectezi „${account.accountName}” din „${workspaceName}”? Verifică postările programate către acest cont în spațiul curent.`
    )) return;
    setDisconnecting(account.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/accounts/${account.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Nu am putut deconecta contul.");
      }
      setNotice(`„${account.accountName}” a fost deconectat din „${workspaceName}”.`);
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Nu am putut deconecta contul.");
    } finally {
      setDisconnecting(null);
    }
  }

  const platforms = Object.keys(CONNECT_CONFIG) as PlatformKey[];

  return (
    <div className="space-y-8">
      {canManageMeta && (
      <section aria-labelledby="meta-accounts-title" className="rounded-2xl border border-signal/30 bg-signal-soft p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 id="meta-accounts-title" className="text-sm font-semibold text-mist-100">Facebook și Instagram</h2>
            <p className="mt-1 text-sm text-mist-500">
              Poți folosi același profil Meta pentru mai mulți clienți. Alege paginile și conturile care aparțin spațiului <strong className="text-mist-100">{workspaceName}</strong>.
            </p>
            <p className="mt-1 text-xs text-mist-500">
              Pentru a folosi alt profil, alege „Conectează-te la un alt cont” pe ecranul de autorizare Facebook. La reconectare, acordă și permisiunile pentru statisticile Facebook și Instagram.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <a
              href="/api/accounts/connect/meta"
              className="rounded-xl border border-signal/40 bg-ink-800 px-4 py-2.5 text-sm font-medium text-signal-bright hover:border-signal transition-colors"
            >
              Conectează prin Facebook
            </a>
            {canOpenPortfolio && (
              <Button type="button" onClick={() => loadSelection("portfolio")} disabled={saving}>
                Alege din Business Portfolio
              </Button>
            )}
          </div>
        </div>
        {source && (
          <div className="mt-5 space-y-3 rounded-xl border border-ink-700 bg-ink-800 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-mist-100">Alege conturile pentru {workspaceName}</h3>
              <Button type="button" size="sm" variant="ghost" onClick={closeSelection} disabled={saving}>Închide</Button>
            </div>
            {loadError ? (
              <div className="space-y-2">
                <p role="alert" className="text-sm text-state-error">{loadError}</p>
                <Button type="button" size="sm" variant="secondary" onClick={() => loadSelection(source)}>Încearcă din nou</Button>
              </div>
            ) : candidates === null ? (
              <p role="status" className="text-sm text-mist-500">Se încarcă lista conturilor Meta…</p>
            ) : candidates.length === 0 ? (
              <p className="text-sm text-mist-500">Nu sunt conturi Meta disponibile. Verifică paginile autorizate în Facebook.</p>
            ) : (
              <>
                <ul className="space-y-2">
                  {candidates.map((account) => (
                    <li key={account.key}>
                      <label className="flex items-center gap-3 rounded-lg border border-ink-700 px-3 py-2.5 has-[:checked]:border-signal">
                        <input
                          type="checkbox"
                          className="h-4 w-4 shrink-0 accent-signal"
                          checked={selected.includes(account.key)}
                          disabled={saving || account.connectedElsewhere}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setSelected((previous) => checked
                              ? [...previous, account.key]
                              : previous.filter((key) => key !== account.key));
                          }}
                        />
                        <PlatformIcon platform={account.platform} size={16} />
                        <span className="min-w-0">
                          <span className="block break-words text-sm text-mist-100">{account.name}</span>
                          <span className="block text-xs text-mist-500">
                            {PLATFORM_META[account.platform].label}
                            {account.connectedElsewhere
                              ? account.connectedHere ? " · Conectat și în alt spațiu" : " · Conectat în alt spațiu"
                              : account.connectedHere ? " · Conectat deja aici" : ""}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <Button type="button" onClick={connectSelection} loading={saving} disabled={selected.length === 0}>
                  Conectează selecția
                </Button>
              </>
            )}
          </div>
        )}
      </section>
      )}
      {accounts.some((account) => account.connectedElsewhere) && (
        <p className="rounded-xl border border-state-warning/30 bg-state-warning/10 px-4 py-3 text-sm text-mist-300">
          Conturile marcate mai jos apar în mai multe spații.
          {canManageMeta && " Poți deconecta fiecare duplicat din spațiul în care a fost adăugat din greșeală."}
        </p>
      )}
      {notice && <p role="status" className="text-sm text-state-success">{notice}</p>}
      {analyticsIncomplete && <p className="text-sm text-mist-500">Unele statistici Meta nu sunt încă disponibile.</p>}
      {actionError && <p role="alert" className="text-sm text-state-error">{actionError}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {platforms.map((platform) => {
          const meta = PLATFORM_META[platform];
          const config = CONNECT_CONFIG[platform];
          const connected = accounts.filter((a) => a.platform === platform);

          return (
            <div key={platform} className="rounded-2xl border border-ink-700 bg-ink-800 shadow-card p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <PlatformIcon platform={platform} size={20} />
                  <span className="font-medium text-sm">{meta.label}</span>
                </div>
                {config.href ? (
                  <a
                    href={config.href}
                    className="text-xs font-medium text-signal-bright hover:underline"
                  >
                    + Conectează
                  </a>
                ) : null}
              </div>

              {config.note && <p className="text-xs text-mist-500 mb-3">{config.note}</p>}

              {connected.length === 0 ? (
                <p className="text-xs text-mist-700">Niciun cont conectat.</p>
              ) : (
                <div className="space-y-2">
                  {connected.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between rounded-lg bg-ink-900 px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {acc.overview?.pictureUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={acc.overview.pictureUrl}
                            alt=""
                            className="h-8 w-8 shrink-0 rounded-full object-cover"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm text-mist-100 truncate">{acc.accountName}</p>
                          {acc.connectedElsewhere && <p className="text-xs font-medium text-state-warning">Conectat și în alt spațiu</p>}
                          {acc.overview ? (
                            <p className="text-xs text-mist-500">
                              {acc.overview.followers != null
                                ? `${acc.overview.followers.toLocaleString("ro-RO")} urmăritori`
                                : "Statistici indisponibile"}
                              {acc.overview.extra ? ` · ${acc.overview.extra}` : ""}
                            </p>
                          ) : (
                            <p className="text-xs text-mist-500">
                              Conectat {new Date(acc.connectedAt).toLocaleDateString("ro-RO")}
                            </p>
                          )}
                        </div>
                      </div>
                      {(canManageMeta || (platform !== "FACEBOOK" && platform !== "INSTAGRAM")) && (
                        <button
                          type="button"
                          onClick={() => disconnect(acc)}
                          disabled={disconnecting !== null}
                          className="shrink-0 text-xs text-state-error hover:underline disabled:opacity-50"
                        >
                          {disconnecting === acc.id ? "Se deconectează…" : "Deconectează"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
