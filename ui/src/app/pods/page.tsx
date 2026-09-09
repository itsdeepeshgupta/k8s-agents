"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { getPods } from "@/lib/api";
import type { MockPod, PodPhase } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import StatusDot from "@/components/ui/StatusDot";
import Tabs from "@/components/ui/Tabs";

type FilterKey = "all" | PodPhase;

const PHASE_TONE: Record<PodPhase, "success" | "warning" | "critical"> = {
  Running: "success",
  Pending: "warning",
  Failed: "critical",
  Succeeded: "success",
  Unknown: "warning",
};

export default function PodsPage() {
  const { selectedCluster } = useCluster();
  const [pods, setPods] = useState<MockPod[]>([]);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    getPods(selectedCluster ?? undefined).then(setPods);
  }, [selectedCluster]);

  const counts = useMemo(
    () => ({
      all: pods.length,
      Running: pods.filter((p) => p.status === "Running").length,
      Pending: pods.filter((p) => p.status === "Pending").length,
      Failed: pods.filter((p) => p.status === "Failed").length,
    }),
    [pods]
  );

  const filtered = pods.filter((pod) => {
    if (filter !== "all" && pod.status !== filter) return false;
    if (search && !pod.name.toLowerCase().includes(search.toLowerCase())) return false;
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
            { key: "Running", label: "Running", count: counts.Running },
            { key: "Pending", label: "Pending", count: counts.Pending },
            { key: "Failed", label: "Failed", count: counts.Failed },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search pods..."
            className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-[13px] text-text-primary placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-muted">
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Namespace</th>
                <th className="px-5 py-3">Node</th>
                <th className="px-5 py-3">Restarts</th>
                <th className="px-5 py-3">CPU</th>
                <th className="px-5 py-3">Memory</th>
                <th className="px-5 py-3">Age</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((pod) => (
                <tr
                  key={pod.name}
                  className={`transition-colors hover:bg-white/5 ${pod.status === "Failed" ? "bg-danger/5" : ""}`}
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <StatusDot tone={PHASE_TONE[pod.status]} />
                      <span className="font-medium text-text-primary">{pod.name}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-text-secondary">{pod.namespace}</td>
                  <td className="px-5 py-3 text-text-secondary">{pod.node}</td>
                  <td className="px-5 py-3">
                    <span className={pod.restarts > 2 ? "text-warning" : "text-text-secondary"}>
                      {pod.restarts}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-text-secondary">{pod.cpu}</td>
                  <td className="px-5 py-3 text-text-secondary">{pod.memory}</td>
                  <td className="px-5 py-3 text-text-muted">{pod.age}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-text-secondary">
                    No pods match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
