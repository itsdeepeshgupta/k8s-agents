"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Card, { CardHeader } from "@/components/ui/Card";
import AreaChartMini from "@/components/ui/AreaChartMini";
import type { ResourceMetric } from "@/lib/mock-data";

function toneFor(percent: number): "success" | "warning" | "danger" {
  if (percent < 60) return "success";
  if (percent < 85) return "warning";
  return "danger";
}

function ResourceTile({ metric }: { metric: ResourceMetric }) {
  const tone = toneFor(metric.percent);
  const toneText = { success: "text-success", warning: "text-warning", danger: "text-danger" }[tone];

  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-text-secondary">{metric.label}</span>
        <span className={`text-sm font-bold ${toneText}`}>{metric.percent}%</span>
      </div>
      <div className="my-1.5">
        <AreaChartMini data={metric.series} tone={tone} height={36} />
      </div>
      <div className="flex items-center justify-between text-[11px] text-text-muted">
        <span>
          {metric.current} / {metric.capacity}
        </span>
        <span>Avg {metric.avg}</span>
      </div>
    </div>
  );
}

export default function ResourceHealthGrid({
  resources,
}: {
  resources: Record<"cpu" | "memory" | "network" | "storage", ResourceMetric>;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Resource Health"
        action={<span className="text-[11px] text-text-muted">Last 1 hour</span>}
      />
      <div className="grid flex-1 grid-cols-2 gap-2.5">
        <ResourceTile metric={resources.cpu} />
        <ResourceTile metric={resources.memory} />
        <ResourceTile metric={resources.network} />
        <ResourceTile metric={resources.storage} />
      </div>
      <div className="mt-3 border-t border-border pt-3">
        <Link href="/metrics" className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
          View full metrics <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </Card>
  );
}
