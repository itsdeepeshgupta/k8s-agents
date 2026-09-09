"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight, Hexagon } from "lucide-react";
import { NAV_SECTIONS } from "@/lib/nav-config";
import { getClusterHealth } from "@/lib/api";
import { useCluster } from "@/lib/ClusterContext";

export default function Sidebar({
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();
  const { selectedCluster } = useCluster();
  const [activeIncidents, setActiveIncidents] = useState(0);

  useEffect(() => {
    getClusterHealth(selectedCluster ?? undefined).then((health) => {
      setActiveIncidents(health.counts.incidents.active);
    });
  }, [selectedCluster]);

  // Investigations/AI Actions have no real data source yet (Phase 1 agents)
  // — leaving their badges undefined rather than a fabricated number.
  const badgeFor: Record<string, number | undefined> = { "/incidents": activeIncidents || undefined };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-surface transition-all duration-200 ${
          collapsed ? "w-[72px]" : "w-[260px]"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div className="flex h-16 items-center gap-2.5 border-b border-border px-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Hexagon className="h-5 w-5" strokeWidth={2.25} />
          </span>
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold text-text-primary">KubeAssist</div>
              <div className="truncate text-[11px] text-text-muted">AI SRE Platform</div>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="mb-5">
              {!collapsed && (
                <div className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-text-muted">
                  {section.title}
                </div>
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  const badge = badgeFor[item.href];
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onCloseMobile}
                        title={collapsed ? item.label : undefined}
                        className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                          active
                            ? "bg-primary/15 text-primary"
                            : "text-text-secondary hover:bg-white/5 hover:text-text-primary"
                        } ${collapsed ? "justify-center" : ""}`}
                      >
                        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
                        {!collapsed && (
                          <>
                            <span className="flex-1 truncate">{item.label}</span>
                            {badge !== undefined && (
                              <span
                                className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold ${
                                  active ? "bg-primary text-white" : "bg-white/10 text-text-secondary"
                                }`}
                              >
                                {badge}
                              </span>
                            )}
                          </>
                        )}
                        {collapsed && badge !== undefined && (
                          <span className="absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-danger" />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <button
          type="button"
          onClick={onToggleCollapsed}
          className="flex items-center gap-2 border-t border-border px-4 py-3 text-[13px] font-medium text-text-secondary transition-colors hover:bg-white/5 hover:text-text-primary"
        >
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          {!collapsed && "Collapse"}
        </button>
      </aside>
    </>
  );
}
