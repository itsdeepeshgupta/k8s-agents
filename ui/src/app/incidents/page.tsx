"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search, Sparkles } from "lucide-react";
import { listIncidents } from "@/lib/api";
import type { Incident, IncidentStatus } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import StatusDot from "@/components/ui/StatusDot";
import Tabs from "@/components/ui/Tabs";

type FilterKey = "all" | IncidentStatus;

export default function IncidentsPage() {
  const { selectedCluster } = useCluster();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    listIncidents(selectedCluster ?? undefined).then(setIncidents);
  }, [selectedCluster]);

  const counts = useMemo(
    () => ({
      all: incidents.length,
      open: incidents.filter((i) => i.status === "open").length,
      investigating: incidents.filter((i) => i.status === "investigating").length,
      resolved: incidents.filter((i) => i.status === "resolved").length,
    }),
    [incidents]
  );

  const filtered = incidents.filter((incident) => {
    if (filter !== "all" && incident.status !== filter) return false;
    if (search && !`${incident.title} ${incident.id}`.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          active={filter}
          onChange={(key) => setFilter(key as FilterKey)}
          options={[
            { key: "all", label: "All", count: counts.all },
            { key: "open", label: "Open", count: counts.open },
            { key: "investigating", label: "Investigating", count: counts.investigating },
            { key: "resolved", label: "Resolved", count: counts.resolved },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search incidents..."
            className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-[13px] text-text-primary placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      <Card padded={false}>
        <div className="divide-y divide-border">
          {filtered.length === 0 && (
            <p className="p-6 text-center text-sm text-text-secondary">No incidents match this filter.</p>
          )}
          {filtered.map((incident) => (
            <Link
              key={incident.id}
              href={`/incidents/${incident.id}`}
              className="flex flex-col gap-2 px-5 py-4 transition-colors hover:bg-white/5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-3">
                <StatusDot tone={incident.severity} className="mt-1.5" />
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-text-primary">{incident.title}</p>
                  <p className="text-[12px] text-text-muted">{incident.id}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 pl-5 sm:pl-0">
                <Badge tone={incident.severity}>{incident.severity}</Badge>
                {incident.aiConfidence > 0 && (
                  <span className="flex items-center gap-1 text-[12px] text-ai">
                    <Sparkles className="h-3 w-3" /> {incident.aiConfidence}%
                  </span>
                )}
                <span className="text-[12px] text-text-muted">{incident.startedAgo}</span>
                <Badge tone={incident.status === "resolved" ? "success" : "neutral"}>{incident.status}</Badge>
              </div>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
