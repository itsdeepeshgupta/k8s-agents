"use client";

import Link from "next/link";
import Card from "@/components/ui/Card";
import Sparkline from "@/components/ui/Sparkline";
import type { COUNTS } from "@/lib/mock-data";

interface Breakdown {
  label: string;
  value: number;
  tone: "success" | "warning" | "danger" | "primary";
  href?: string;
}

interface KpiDef {
  key: string;
  label: string;
  total: number;
  href: string;
  breakdown: Breakdown[];
  sparkline: number[];
}

const TONE_TEXT: Record<Breakdown["tone"], string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  primary: "text-primary",
};

function KpiCard({ kpi }: { kpi: KpiDef }) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[13px] text-text-secondary">{kpi.label}</div>
          <Link href={kpi.href} className="text-[30px] font-bold leading-tight text-text-primary hover:text-primary">
            {kpi.total}
          </Link>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px]">
        {kpi.breakdown.map((item) => {
          const content = (
            <span className={TONE_TEXT[item.tone]}>
              {item.value} {item.label}
            </span>
          );
          return item.href ? (
            <Link key={item.label} href={item.href} className="hover:underline">
              {content}
            </Link>
          ) : (
            <span key={item.label}>{content}</span>
          );
        })}
      </div>
      <div className="mt-3">
        <Sparkline data={kpi.sparkline} tone="primary" />
      </div>
    </Card>
  );
}

export default function KpiRow({
  counts,
  sparklines,
}: {
  counts: typeof COUNTS;
  sparklines: Record<string, number[]>;
}) {
  const kpis: KpiDef[] = [
    {
      key: "nodes",
      label: "Nodes",
      total: counts.nodes.total,
      href: "/nodes",
      breakdown: [{ label: "Healthy", value: counts.nodes.healthy, tone: "success", href: "/nodes" }],
      sparkline: sparklines.nodes,
    },
    {
      key: "pods",
      label: "Pods",
      total: counts.pods.total,
      href: "/pods",
      breakdown: [
        { label: "Running", value: counts.pods.running, tone: "success", href: "/pods?status=running" },
        { label: "Pending", value: counts.pods.pending, tone: "warning", href: "/pods?status=pending" },
        { label: "Failed", value: counts.pods.failed, tone: "danger", href: "/pods?status=failed" },
      ],
      sparkline: sparklines.pods,
    },
    {
      key: "deployments",
      label: "Deployments",
      total: counts.deployments.total,
      href: "/workloads",
      breakdown: [
        { label: "Healthy", value: counts.deployments.healthy, tone: "success", href: "/workloads" },
        { label: "Degraded", value: counts.deployments.degraded, tone: "danger", href: "/workloads" },
      ],
      sparkline: sparklines.deployments,
    },
    {
      key: "namespaces",
      label: "Namespaces",
      total: counts.namespaces.total,
      href: "/namespaces",
      breakdown: [
        { label: "Active", value: counts.namespaces.active, tone: "success", href: "/namespaces" },
        { label: "Terminating", value: counts.namespaces.terminating, tone: "warning", href: "/namespaces" },
      ],
      sparkline: sparklines.namespaces,
    },
    {
      key: "alerts",
      label: "Alerts",
      total: counts.alerts.total,
      href: "/incidents",
      breakdown: [
        { label: "Critical", value: counts.alerts.critical, tone: "danger", href: "/incidents?severity=critical" },
        { label: "Warning", value: counts.alerts.warning, tone: "warning", href: "/incidents?severity=warning" },
      ],
      sparkline: sparklines.alerts,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      {kpis.map((kpi) => (
        <KpiCard key={kpi.key} kpi={kpi} />
      ))}
    </div>
  );
}
