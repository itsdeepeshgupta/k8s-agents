"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, Check, ChevronDown, Menu, RefreshCw, Server } from "lucide-react";
import { findRouteMeta } from "@/lib/nav-config";
import { useCluster } from "@/lib/ClusterContext";
import { useWebSocket } from "@/lib/useWebSocket";

function formatClock(date: Date): string {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function useClickOutside(onOutside: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handler(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) onOutside();
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onOutside]);
  return ref;
}

function ClusterSwitcher() {
  const { clusters, selectedCluster, setSelectedCluster, loading } = useCluster();
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));

  const label = loading ? "Loading…" : (selectedCluster ?? "No cluster");

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
      >
        <Server className="h-3.5 w-3.5" />
        {label}
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 rounded-xl border border-border bg-card p-2 shadow-card">
          <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            Clusters
          </div>
          {clusters.length === 0 && !loading && (
            <p className="px-2 py-2 text-[12px] text-text-secondary">
              No clusters reporting yet — is the Watcher running?
            </p>
          )}
          {clusters.map((cluster) => (
            <button
              key={cluster.cluster_id}
              type="button"
              onClick={() => {
                setSelectedCluster(cluster.cluster_id);
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-[13px] hover:bg-white/5"
            >
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                <span className="font-medium text-text-primary">{cluster.cluster_id}</span>
              </span>
              {cluster.cluster_id === selectedCluster && <Check className="h-3.5 w-3.5 text-primary" />}
            </button>
          ))}
          <div className="mt-1 border-t border-border px-2 pt-2 text-[11px] leading-relaxed text-text-muted">
            To add another cluster (e.g. dev, uat, prod), start another Watcher against that
            kubeconfig context:
            <code className="mt-1 block rounded-md bg-white/5 px-1.5 py-1 font-mono text-[10px] text-text-secondary">
              CLUSTER_ID=uat KUBECONFIG_CONTEXT=kind-uat python -m services.watcher.main
            </code>
            It shares this same Postgres + dashboard — no UI setup needed.
          </div>
        </div>
      )}
    </div>
  );
}

function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-white/5 hover:text-text-primary"
        title="Notifications"
      >
        <Bell className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-border bg-card p-3 shadow-card">
          <p className="text-[13px] font-medium text-text-primary">No new notifications</p>
          <p className="mt-1 text-[12px] text-text-secondary">
            Slack/Teams alert delivery arrives in a later phase. Incidents detected right now show
            up on the Overview and Incidents pages.
          </p>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2 py-1.5 transition-colors hover:border-border-hover"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-white">
          SA
        </span>
        <span className="hidden text-xs font-medium text-text-secondary md:inline">SRE Admin</span>
        <ChevronDown className="hidden h-3.5 w-3.5 text-text-muted md:inline" />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-border bg-card p-3 shadow-card">
          <p className="text-[12px] text-text-secondary">
            Single-user, no-login mode by design — this is a personal SRE cockpit, not a
            multi-tenant admin console.
          </p>
        </div>
      )}
    </div>
  );
}

export default function TopHeader({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const pathname = usePathname();
  const { title, description } = findRouteMeta(pathname);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const { connected } = useWebSocket(() => {});

  useEffect(() => {
    setLastUpdated(formatClock(new Date()));
  }, [pathname]);

  function handleRefresh() {
    setSpinning(true);
    setLastUpdated(formatClock(new Date()));
    setTimeout(() => setSpinning(false), 600);
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileNav}
          className="rounded-lg p-1.5 text-text-secondary hover:bg-white/5 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-[20px] font-semibold leading-tight text-text-primary sm:text-2xl">
            {title}
          </h1>
          {description && (
            <p className="hidden truncate text-xs text-text-secondary sm:block">{description}</p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <span
          className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium md:flex ${
            connected
              ? "border-success/30 bg-success/10 text-success"
              : "border-border bg-surface text-text-muted"
          }`}
          title={connected ? "WebSocket connected to the API Gateway" : "WebSocket disconnected — is the API Gateway running?"}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? "animate-pulse bg-success" : "bg-text-muted"}`} />
          {connected ? "Live" : "Disconnected"}
        </span>
        <span className="hidden text-xs text-text-muted lg:inline">
          Last updated: {lastUpdated ?? "—"}
        </span>
        <button
          type="button"
          onClick={handleRefresh}
          className="rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-white/5 hover:text-text-primary"
          title="Refresh"
        >
          <RefreshCw className={`h-4 w-4 ${spinning ? "animate-spin" : ""}`} />
        </button>

        <ClusterSwitcher />
        <NotificationsMenu />
        <UserMenu />
      </div>
    </header>
  );
}
