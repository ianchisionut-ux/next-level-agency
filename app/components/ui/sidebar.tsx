"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { WorkspaceSwitcher, WorkspaceOption } from "@/app/components/ui/workspace-switcher";
import { Activity, CalendarDays, ChartNoAxesColumn, LogOut, Megaphone, Plus, Target } from "lucide-react";
import "./sidebar.css";

const NAV_GROUPS = [
  { label: "Clienți & lucru", items: [
    { href: "/dashboard", label: "Timeline", icon: TimelineIcon },
    { href: "/dashboard/compose", label: "Postare nouă", icon: ComposeIcon },
    { href: "/dashboard/campaigns", label: "Campanii", icon: CampaignIcon },
    { href: "/dashboard/analytics", label: "Analiză", icon: ChartIcon },
    { href: "/dashboard/campaigns/paid", label: "Reclame", icon: AdsIcon },
    { href: "/dashboard/accounts", label: "Conturi conectate", icon: LinkIcon },
    { href: "/dashboard/oferte-web", label: "Oferte Web", icon: InboxIcon, superAdminOnly: true },
    { href: "/dashboard/portofoliu", label: "Portofoliu site", icon: LinkIcon, superAdminOnly: true },
  ]},
  { label: "Intern", items: [
    { href: "/dashboard/email", label: "E-mail", icon: InboxIcon, superAdminOnly: true },
    { href: "/dashboard/calendar", label: "Calendar intern", icon: CalendarIcon },
    { href: "/dashboard/registru", label: "Registru intern", icon: RegistryIcon },
    { href: "/dashboard/registru-acte", label: "Registru acte", icon: RegistryIcon, superAdminOnly: true },
    { href: "/dashboard/contabilitate", label: "Facturare", icon: InvoiceIcon, superAdminOnly: true },
    { href: "/dashboard/settings/members", label: "Membri", icon: UsersIcon },
    { href: "/dashboard/settings/workspace", label: "Spații de lucru", icon: SettingsIcon },
  ]},
];

export function Sidebar({
  workspaces,
  activeWorkspaceId,
  userName,
  isSuperAdmin,
}: {
  workspaces: WorkspaceOption[];
  activeWorkspaceId: string;
  userName: string;
  isSuperAdmin: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const editorial = pathname === "/dashboard" && !!search.get("calendar");
  const mobileRail = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ pointerId: number; startX: number; collapsed: boolean } | null>(null);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem("signal.sidebar.collapsed") === "true"); } catch { /* Storage can be disabled. */ }
  }, []);
  function setSidebarCollapsed(next: boolean) {
    setCollapsed(next);
    try { localStorage.setItem("signal.sidebar.collapsed", String(next)); } catch { /* Keep the current-session preference. */ }
  }
  function startSidebarDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, collapsed };
    setDragging(true);
  }
  function endSidebarDrag(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const activeDrag = drag.current;
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled) return;
    const movement = event.clientX - activeDrag.startX;
    // A deliberate directional drag is required; clicking the rail leaves the layout unchanged.
    if (!activeDrag.collapsed && movement <= -32) setSidebarCollapsed(true);
    else if (activeDrag.collapsed && movement >= 32) setSidebarCollapsed(false);
  }
  function handleSidebarKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && drag.current) {
      const activePointer = drag.current.pointerId;
      drag.current = null;
      setDragging(false);
      if (event.currentTarget.hasPointerCapture(activePointer)) event.currentTarget.releasePointerCapture(activePointer);
      event.preventDefault();
    } else if (["ArrowLeft", "ArrowRight", "Home", "End", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      if (drag.current) return;
      if (event.key === "ArrowLeft" || event.key === "Home") setSidebarCollapsed(true);
      else if (event.key === "ArrowRight" || event.key === "End") setSidebarCollapsed(false);
      else setSidebarCollapsed(!collapsed);
    }
  }
  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.superAdminOnly || isSuperAdmin),
  }));

  function activeSection(href: string) {
    if (href === "/dashboard") return pathname === href || pathname.startsWith("/dashboard/posts/");
    if (pathname === "/dashboard/campaigns/paid") return pathname === href;
    return pathname === href || pathname.startsWith(href + "/");
  }
  useEffect(() => {
    const rail = mobileRail.current;
    const current = rail?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rail || !current) return;
    const center = () => {
      if (!rail.clientWidth) return;
      rail.scrollTo({ left: current.offsetLeft - (rail.clientWidth - current.offsetWidth) / 2,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    };
    const observer = new ResizeObserver(center);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [pathname, editorial]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      <header className="signal-mobile-header fixed inset-x-0 top-0 z-40 bg-nav-bg text-nav-text lg:hidden">
        <div className="flex h-14 items-center gap-2 px-3">
          <Link href="/dashboard" aria-label="Signal · Timeline" className="flex h-11 shrink-0 items-center gap-1.5 font-bold tracking-tight">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-mark-dark.png" alt="" className="size-8 object-contain" />Signal
          </Link>
          <WorkspaceSwitcher key={pathname} workspaces={workspaces} activeId={activeWorkspaceId} />
          <button type="button" onClick={handleLogout} aria-label="Ieși din cont" title="Ieși din cont"
            className="grid size-11 shrink-0 place-items-center rounded-xl text-nav-text-muted hover:bg-nav-bg-hover">
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
        <nav ref={mobileRail} aria-label="Secțiuni Signal" className="signal-mobile-rail">
          {visibleNavGroups.flatMap(group => group.items).map(item =>
            <Link key={item.href} href={item.href} prefetch={false} aria-current={activeSection(item.href) ? "page" : undefined}>
              {item.label}
            </Link>)}
        </nav>
      </header>
      <footer className="signal-mobile-dock fixed inset-x-0 bottom-0 z-40 lg:hidden">
        <nav aria-label="Acces rapid" className="mx-auto grid max-w-xl grid-cols-5 items-center">
          {[
            { href: "/dashboard", label: "Timeline", icon: Activity, active: activeSection("/dashboard") && !editorial },
            { href: "/dashboard?calendar=month#editorial", label: "Calendar", icon: CalendarDays, active: editorial },
            { href: "/dashboard/compose", label: "Postare nouă", icon: Plus, active: activeSection("/dashboard/compose") },
            { href: "/dashboard/campaigns", label: "Campanii", icon: Megaphone, active: activeSection("/dashboard/campaigns") },
            { href: "/dashboard/analytics", label: "Analiză", icon: ChartNoAxesColumn, active: activeSection("/dashboard/analytics") },
          ].map(({ href, label, icon: Icon, active }) => (
            <Link key={href} href={href} prefetch={false} aria-current={active ? "page" : undefined}
              className={Icon === Plus ? "signal-quick-compose" : undefined}>
              <Icon size={Icon === Plus ? 26 : 21} strokeWidth={active ? 2.35 : 1.85} aria-hidden="true" />
              <span className={Icon === Plus ? "sr-only" : undefined}>{label}</span>
            </Link>
          ))}
        </nav>
      </footer>

      <aside
        data-collapsed={collapsed}
        data-dragging={dragging}
        className="signal-sidebar fixed inset-y-0 left-0 z-50 hidden w-60 flex-col border-r border-nav-border bg-nav-bg text-nav-text lg:flex"
      >
        <div
          role="separator"
          tabIndex={0}
          aria-label="Redimensionează meniul lateral"
          aria-orientation="vertical"
          aria-controls="signal-primary-navigation"
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={collapsed ? 0 : 1}
          aria-valuetext={collapsed ? "Meniu restrâns" : "Meniu extins"}
          aria-keyshortcuts="ArrowLeft ArrowRight Home End Enter Space"
          className="signal-sidebar-resize-handle"
          onPointerDown={startSidebarDrag}
          onPointerUp={endSidebarDrag}
          onPointerCancel={(event) => endSidebarDrag(event, true)}
          onLostPointerCapture={(event) => endSidebarDrag(event, true)}
          onKeyDown={handleSidebarKey}
        />
        <div className="signal-sidebar-header px-5 py-6">
          <div className="signal-sidebar-brand flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/logo-mark-dark.png" alt="Next Level" className="h-9 w-9 object-contain" />
              <span className="signal-sidebar-label font-display font-semibold text-lg tracking-tight text-nav-text">Signal</span>
            </div>
          </div>
          <WorkspaceSwitcher workspaces={workspaces} activeId={activeWorkspaceId} compact={collapsed} />
        </div>

      <nav id="signal-primary-navigation" aria-label="Navigare Signal" className="signal-sidebar-nav flex-1 overflow-y-auto px-3">
        {visibleNavGroups.map((group) => (
          <div key={group.label} className="signal-sidebar-nav-group mb-5">
            <div className="signal-sidebar-group-label mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-nav-text-muted/60">{group.label}</div>
            <div className="signal-sidebar-nav-items space-y-1">
              {group.items.map((item) => {
                const active = activeSection(item.href);
                const Icon = item.icon;
                return <Link key={item.href} href={item.href} title={item.label} aria-label={item.label} aria-current={active ? "page" : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${active ? "bg-nav-bg-hover text-nav-link-active font-medium" : "text-nav-text-muted hover:bg-nav-bg-hover hover:text-nav-text"}`}><Icon active={active}/><span className="signal-sidebar-label">{item.label}</span></Link>;
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="signal-sidebar-footer px-5 py-5 border-t border-nav-border space-y-3">
        <Link
          href="/dashboard/compose"
          title="Postare nouă"
          aria-label="Postare nouă"
          className="flex items-center justify-center gap-2 w-full rounded-xl bg-signal hover:bg-signal-bright transition-colors text-white text-sm font-medium py-2.5"
        >
          <PlusIcon /> <span className="signal-sidebar-label">Postare nouă</span>
        </Link>
        <div className="signal-sidebar-user flex items-center justify-between px-1">
          <span title={userName} className="signal-sidebar-label text-xs text-nav-text-muted truncate">{userName}</span>
          <button onClick={handleLogout} title="Ieși din cont" aria-label="Ieși din cont" className="inline-flex min-h-8 items-center justify-center gap-1.5 text-xs text-nav-text-muted hover:text-nav-text transition-colors">
            <LogOut size={15} aria-hidden="true" /><span className="signal-sidebar-label">Ieși din cont</span>
          </button>
        </div>
      </div>
      </aside>
    </>
  );
}

function AdsIcon({ active }: { active: boolean }) {
  return <Target size={18} aria-hidden="true" color={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth={1.8} />;
}
function TimelineIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M3 12h4l2-6 4 12 2-6h6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function ComposeIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function ChartIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M4 20V10M12 20V4M20 20v-7" strokeLinecap="round" />
    </svg>
  );
}
function LinkIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M9 12a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M15 12a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function UsersIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function CalendarIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18" strokeLinecap="round" />
    </svg>
  );
}
function CampaignIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M3 11v2a2 2 0 0 0 2 2h1l5 4V5L6 9H5a2 2 0 0 0-2 2ZM17 8a5 5 0 0 1 0 8M20 5a9 9 0 0 1 0 14" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  );
}
function InboxIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function InvoiceIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M6 3h12a2 2 0 0 1 2 2v16l-3-2-3 2-3-2-3 2-3-2V5a2 2 0 0 1 2-2Z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 8h6M9 12h6M9 16h3" strokeLinecap="round" />
    </svg>
  );
}
function SettingsIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function RegistryIcon({ active }: { active: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? "#7C9CFF" : "#8A8F9C"} strokeWidth="1.8">
      <path d="M9 3h6a2 2 0 0 1 2 2v14l-5-3-5 3V5a2 2 0 0 1 2-2Z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 8h6M9 12h6" strokeLinecap="round" />
    </svg>
  );
}
