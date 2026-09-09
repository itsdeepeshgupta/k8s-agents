"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Box, FileCode2, GitBranch, RefreshCw } from "lucide-react";
import { getChanges } from "@/lib/api";
import type { ChangeEntry, ChangeType } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Tabs from "@/components/ui/Tabs";

const TYPE_ICON: Record<ChangeType, typeof Box> = {
  deployment: Box,
  configmap: FileCode2,
  image: GitBranch,
  argocd: RefreshCw,
};

const TYPE_COLOR: Record<ChangeType, string> = {
  deployment: "bg-primary/15 text-primary",
  configmap: "bg-ai/15 text-ai",
  image: "bg-warning/15 text-warning",
  argocd: "bg-success/15 text-success",
};

type FilterKey = "all" | ChangeType;

export default function ChangesPage() {
  const { selectedCluster } = useCluster();
  const [changes, setChanges] = useState<ChangeEntry[]>([]);
  const [filter, setFilter] = useState<FilterKey>("all");

  useEffect(() => {
    getChanges(selectedCluster ?? undefined).then(setChanges);
  }, [selectedCluster]);

  const filtered = filter === "all" ? changes : changes.filter((change) => change.type === filter);

  return (
    <div className="space-y-4">
      <Tabs
        active={filter}
        onChange={(key) => setFilter(key as FilterKey)}
        options={[
          { key: "all", label: "All" },
          { key: "deployment", label: "Deployments" },
          { key: "configmap", label: "ConfigMaps" },
          { key: "image", label: "Images" },
          { key: "argocd", label: "ArgoCD" },
        ]}
      />

      <Card padded={false}>
        <ul className="divide-y divide-border">
          {filtered.map((change, index) => {
            const Icon = TYPE_ICON[change.type];
            return (
              <li key={index} className="flex items-start gap-3 px-5 py-4">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TYPE_COLOR[change.type]}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-text-primary">{change.title}</span>
                    {change.linkedIncidentId && (
                      <Link href={`/incidents/${change.linkedIncidentId}`}>
                        <Badge tone="critical">{change.linkedIncidentId}</Badge>
                      </Link>
                    )}
                  </div>
                  <p className="text-[12px] text-text-secondary">{change.detail}</p>
                </div>
                <span className="shrink-0 text-[12px] text-text-muted">{change.time}</span>
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="p-6 text-center text-sm text-text-secondary">No changes of this type.</li>
          )}
        </ul>
      </Card>
    </div>
  );
}
