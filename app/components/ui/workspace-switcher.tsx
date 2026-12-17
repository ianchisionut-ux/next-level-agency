"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export interface WorkspaceOption {
  id: string;
  name: string;
  role: string;
}

export function WorkspaceSwitcher({
  workspaces,
  activeId,
  compact = false,
}: {
  workspaces: WorkspaceOption[];
  activeId: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !trigger.current?.parentElement?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);

  async function switchTo(id: string) {
    if (switching) return;
    setSwitching(true);
    setSwitchError("");
    try {
      const res = await fetch("/api/workspaces/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: id }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Nu am putut schimba spațiul de lucru.");
      }
      // Reload the dashboard after the workspace cookie changes so prefetched
      // routes and open client-side forms cannot retain the previous client.
      window.location.assign("/dashboard");
    } catch (error) {
      setSwitchError(error instanceof Error ? error.message : "Nu am putut schimba spațiul de lucru.");
      setSwitching(false);
    }
  }

  async function createWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim() }),
    });
    if (res.ok) {
      setNewName("");
      setCreating(false);
      setOpen(false);
      router.push("/dashboard");
      router.refresh();
    }
  }

  return (
    <div className="signal-workspace-switcher relative" data-compact={compact}>
      <button
        ref={trigger}
        type="button"
        title={`Schimbă clientul · ${active?.name ?? "Spațiu de lucru"}`}
        aria-label={`Schimbă clientul · ${active?.name ?? "Spațiu de lucru"}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={switching}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-nav-bg-hover transition-colors"
      >
        <span className="signal-workspace-initial" aria-hidden="true">{(active?.name ?? "S").slice(0, 2).toLocaleUpperCase("ro-RO")}</span>
        <div className="signal-workspace-label min-w-0">
          <p className="text-sm font-medium text-nav-text truncate">{active?.name ?? "Spațiu de lucru"}</p>
          <p className="text-xs text-nav-text-muted">{roleLabel(active?.role)}</p>
        </div>
        <svg className="signal-workspace-chevron shrink-0" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A8F9C" strokeWidth="2">
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div role="dialog" aria-label="Alege clientul" className="signal-workspace-popup absolute left-0 right-0 top-full mt-1 rounded-xl border border-nav-border-strong bg-nav-bg shadow-card z-20 overflow-hidden">
          {workspaces.map((w) => (
            <button
              key={w.id}
              disabled={switching}
              onClick={() => switchTo(w.id)}
              className={`w-full text-left px-3 py-2 text-sm hover:bg-nav-bg-hover transition-colors ${
                w.id === activeId ? "text-signal-bright" : "text-nav-text"
              }`}
            >
              {w.name}
            </button>
          ))}
          {switchError && <p role="alert" className="px-3 py-2 text-xs text-state-error">{switchError}</p>}
          <div className="border-t border-nav-border p-2">
            {creating ? (
              <form onSubmit={createWorkspace} className="flex gap-1.5">
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nume client/brand"
                  className="input-on-dark flex-1"
                />
                <button type="submit" className="text-xs text-signal-bright font-medium px-2">
                  Creează
                </button>
              </form>
            ) : (
              <button
                onClick={() => setCreating(true)}
                className="w-full text-left px-1 py-1 text-xs text-nav-text-muted hover:text-nav-text transition-colors"
              >
                + Spațiu nou (client/brand)
              </button>
            )}
          </div>
          <div className="border-t border-nav-border p-2">
            <Link
              href="/dashboard/settings/workspace"
              onClick={() => setOpen(false)}
              className="block w-full rounded-lg px-1 py-1.5 text-left text-xs text-nav-text-muted transition-colors hover:text-nav-text"
            >
              Gestionează spațiile (redenumește / șterge)
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function roleLabel(role?: string) {
  if (role === "OWNER") return "Proprietar";
  if (role === "EDITOR") return "Editor";
  if (role === "VIEWER") return "Vizualizare";
  return "";
}
