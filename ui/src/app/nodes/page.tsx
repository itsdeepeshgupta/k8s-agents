"use client";

import { useEffect, useState } from "react";
import { getNodes } from "@/lib/api";
import type { MockNode } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card, { CardHeader } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import ProgressBar from "@/components/ui/ProgressBar";

function toneFor(percent: number): "success" | "warning" | "danger" {
  if (percent < 60) return "success";
  if (percent < 85) return "warning";
  return "danger";
}

function ResourceBar({ label, percent }: { label: string; percent: number }) {
  const tone = toneFor(percent);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[12px]">
        <span className="text-text-secondary">{label}</span>
        <span className={`font-semibold ${{ success: "text-success", warning: "text-warning", danger: "text-danger" }[tone]}`}>
          {percent}%
        </span>
      </div>
      <ProgressBar percent={percent} tone={tone} />
    </div>
  );
}

function NodeCard({ node }: { node: MockNode }) {
  return (
    <Card className="max-w-2xl">
      <CardHeader
        title={node.name}
        badge={<Badge tone="neutral">{node.role}</Badge>}
        action={<Badge tone={node.status === "Ready" ? "success" : "critical"}>{node.status}</Badge>}
      />
      <p className="mb-3 text-[12px] text-text-muted">
        {node.version} · {node.pods}/{node.podCapacity} pods · {node.age}
      </p>

      <div className="mb-4 space-y-3">
        <ResourceBar label="CPU" percent={node.cpuPercent} />
        <ResourceBar label="Memory" percent={node.memoryPercent} />
        <ResourceBar label="Disk" percent={node.diskPercent} />
      </div>

      <div className="mb-4">
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
          Conditions
        </div>
        <table className="w-full text-[12px]">
          <tbody>
            {node.conditions.map((condition) => (
              <tr key={condition.type} className="border-t border-border first:border-t-0">
                <td className="py-1.5 pr-2 text-text-secondary">{condition.type}</td>
                <td className="py-1.5 pr-2">
                  <span className={condition.status === "True" && condition.type !== "Ready" ? "text-warning" : "text-success"}>
                    {condition.status}
                  </span>
                </td>
                <td className="py-1.5 text-text-muted">{condition.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
          Top Pods by Usage
        </div>
        <ul className="space-y-1">
          {node.topPods.map((pod) => (
            <li key={pod.name} className="flex items-center justify-between text-[12px]">
              <span className="truncate text-text-secondary">{pod.name}</span>
              <span className="shrink-0 text-text-muted">
                {pod.cpu} · {pod.memory}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

export default function NodesPage() {
  const { selectedCluster } = useCluster();
  const [nodes, setNodes] = useState<MockNode[]>([]);

  useEffect(() => {
    getNodes(selectedCluster ?? undefined).then(setNodes);
  }, [selectedCluster]);

  if (nodes.length === 0) {
    return <p className="p-8 text-center text-sm text-text-secondary">No nodes reporting yet.</p>;
  }

  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
      {nodes.map((node) => (
        <NodeCard key={node.name} node={node} />
      ))}
    </div>
  );
}
