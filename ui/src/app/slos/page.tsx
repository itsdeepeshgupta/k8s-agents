"use client";

import { useEffect, useState } from "react";
import { Gauge } from "lucide-react";
import { getSlo } from "@/lib/api";
import type { SLO } from "@/lib/mock-data";
import Card, { CardHeader } from "@/components/ui/Card";
import ProgressBar from "@/components/ui/ProgressBar";

function StatTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "success" | "warning" | "danger" }) {
  const toneClass = tone ? { success: "text-success", warning: "text-warning", danger: "text-danger" }[tone] : "text-text-primary";
  return (
    <Card>
      <div className="text-[12px] text-text-secondary">{label}</div>
      <div className={`mt-1 text-[28px] font-bold ${toneClass}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-text-muted">{sub}</div>}
    </Card>
  );
}

export default function SloPage() {
  const [slo, setSlo] = useState<typeof SLO | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getSlo()
      .then(setSlo)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return null;

  if (!slo) {
    return (
      <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
        <Gauge className="h-6 w-6 text-text-muted" />
        <p className="text-sm font-medium text-text-primary">SLO tracking isn&apos;t available yet</p>
        <p className="max-w-sm text-sm text-text-secondary">
          This needs the SLO Tracker agent, which isn&apos;t built yet — no real availability,
          error-rate, or latency data exists to show.
        </p>
      </Card>
    );
  }

  const availabilityOk = slo.availability.current >= slo.availability.target;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile
          label="Availability"
          value={`${slo.availability.current}%`}
          sub={`Target: ${slo.availability.target}%`}
          tone={availabilityOk ? "success" : "danger"}
        />
        <StatTile label="Error Rate" value={`${slo.errorRatePercent}%`} tone={slo.errorRatePercent < 1 ? "success" : "warning"} />
        <StatTile label="P99 Latency" value={`${slo.p99LatencyMs} ms`} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Error Budget" />
          <div className="mb-2 flex items-center justify-between text-[13px]">
            <span className="text-text-secondary">Remaining</span>
            <span className="font-semibold text-text-primary">{slo.errorBudgetRemainingPercent}%</span>
          </div>
          <ProgressBar
            percent={slo.errorBudgetRemainingPercent}
            tone={slo.errorBudgetRemainingPercent > 40 ? "success" : slo.errorBudgetRemainingPercent > 15 ? "warning" : "danger"}
          />
          <div className="mt-4 flex items-center justify-between text-[13px]">
            <span className="text-text-secondary">Burn Rate</span>
            <span className={`font-semibold ${slo.burnRate > 1 ? "text-warning" : "text-success"}`}>
              {slo.burnRate}x
            </span>
          </div>
        </Card>

        <Card>
          <CardHeader title="Incident Response" />
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <div className="text-xl font-bold text-text-primary">{slo.mttdMinutes}m</div>
              <div className="text-[11px] text-text-muted">MTTD</div>
            </div>
            <div>
              <div className="text-xl font-bold text-text-primary">{slo.mttrMinutes}m</div>
              <div className="text-[11px] text-text-muted">MTTR</div>
            </div>
            <div>
              <div className="text-xl font-bold text-text-primary">{slo.incidentCount30d}</div>
              <div className="text-[11px] text-text-muted">Incidents (30d)</div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
