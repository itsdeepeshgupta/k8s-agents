"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getResourceHealth } from "@/lib/api";
import type { ResourceMetric } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card, { CardHeader } from "@/components/ui/Card";

const TONE_COLORS: Record<string, string> = {
  cpu: "#3b82f6",
  memory: "#a855f7",
  network: "#22c55e",
  storage: "#f59e0b",
};

const RANGE_MINUTES: Record<string, number> = { "15m": 15, "1h": 60, "24h": 1440, "7d": 10080 };

// The backend already returns evenly-spaced real Prometheus samples across
// exactly `totalMinutes` (see /metrics/cluster/history) — this only turns
// that real series into {time, value} points for the chart, it never
// invents values.
function toChartData(series: number[], totalMinutes: number): { time: string; value: number }[] {
  const now = new Date();
  const stepMinutes = series.length > 1 ? totalMinutes / (series.length - 1) : totalMinutes;
  const showDate = totalMinutes > 60 * 24;
  return series.map((value, i) => {
    const minutesAgo = (series.length - 1 - i) * stepMinutes;
    const time = new Date(now.getTime() - minutesAgo * 60000);
    return {
      time: showDate
        ? time.toLocaleDateString([], { month: "short", day: "numeric" })
        : time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      value: Math.round(value),
    };
  });
}

function MetricChart({
  metricKey,
  metric,
  rangeMinutes,
}: {
  metricKey: string;
  metric: ResourceMetric;
  rangeMinutes: number;
}) {
  const data = toChartData(metric.series, rangeMinutes);
  const color = TONE_COLORS[metricKey] ?? "#3b82f6";
  const gradientId = `metric-gradient-${metricKey}`;

  return (
    <Card>
      <CardHeader
        title={metric.label}
        action={<span className="text-lg font-bold text-text-primary">{metric.percent}%</span>}
      />
      <div className="mb-3 h-56">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
            <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#6b7280" }} minTickGap={40} />
            <YAxis tick={{ fontSize: 10, fill: "#6b7280" }} width={32} domain={[0, 100]} />
            <Tooltip
              contentStyle={{ background: "#121a29", border: "1px solid #1f2937", fontSize: 12, borderRadius: 8 }}
              labelStyle={{ color: "#9ca3af" }}
            />
            <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill={`url(#${gradientId})`} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center justify-between text-[12px] text-text-secondary">
        <span>
          Current: <span className="text-text-primary">{metric.current}</span>
        </span>
        <span>
          Capacity: <span className="text-text-primary">{metric.capacity}</span>
        </span>
        <span>
          Avg: <span className="text-text-primary">{metric.avg}</span>
        </span>
      </div>
    </Card>
  );
}

export default function MetricsPage() {
  const { selectedCluster } = useCluster();
  const [resources, setResources] = useState<Record<string, ResourceMetric> | null>(null);
  const [range, setRange] = useState("1h");

  useEffect(() => {
    getResourceHealth(selectedCluster ?? undefined, RANGE_MINUTES[range]).then(setResources);
  }, [selectedCluster, range]);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <select
          value={range}
          onChange={(event) => setRange(event.target.value)}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-[13px] text-text-primary focus:border-primary focus:outline-none"
        >
          <option value="15m">Last 15 min</option>
          <option value="1h">Last 1 hour</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
        </select>
      </div>

      {resources && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <MetricChart metricKey="cpu" metric={resources.cpu} rangeMinutes={RANGE_MINUTES[range]} />
          <MetricChart metricKey="memory" metric={resources.memory} rangeMinutes={RANGE_MINUTES[range]} />
          <MetricChart metricKey="network" metric={resources.network} rangeMinutes={RANGE_MINUTES[range]} />
          <MetricChart metricKey="storage" metric={resources.storage} rangeMinutes={RANGE_MINUTES[range]} />
        </div>
      )}
    </div>
  );
}
