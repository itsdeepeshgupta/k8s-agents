"use client";

import { useState } from "react";
import { AlertOctagon, Gauge } from "lucide-react";
import Card, { CardHeader } from "@/components/ui/Card";
import type { BUSINESS_IMPACT } from "@/lib/mock-data";

type View = "business" | "technical";

export default function BusinessImpactCard({ impact }: { impact: typeof BUSINESS_IMPACT | null }) {
  const [view, setView] = useState<View>("business");

  if (!impact) {
    return (
      <Card className="flex h-full flex-col items-center justify-center gap-2 text-center">
        <Gauge className="h-5 w-5 text-text-muted" />
        <p className="text-[13px] font-medium text-text-primary">Business impact not available</p>
        <p className="max-w-[220px] text-[12px] text-text-secondary">
          This platform doesn&apos;t collect request-level metrics yet, so there&apos;s no real
          source for affected requests/error rate. Arrives with a future business-impact agent.
        </p>
      </Card>
    );
  }

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Business Impact"
        action={
          <div className="flex rounded-lg border border-border bg-surface p-0.5 text-[11px] font-medium">
            {(["business", "technical"] as View[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setView(option)}
                className={`rounded-md px-2 py-1 capitalize transition-colors ${
                  view === option ? "bg-primary text-white" : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {option} View
              </button>
            ))}
          </div>
        }
      />

      <div className="mb-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2">
        <AlertOctagon className="h-4 w-4 shrink-0 text-danger" />
        <span className="text-[13px] font-semibold text-danger">{impact.impact}</span>
      </div>

      <p className="mb-4 text-[13px] text-text-secondary">
        {view === "business"
          ? impact.summary
          : `Incident ${impact.incidentId}: request error rate elevated to ${impact.errorRatePercent}% ` +
            `across affected services, ${impact.affectedRequestsPerMin}/min requests impacted.`}
      </p>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-white/5 p-2.5">
          <div className="text-lg font-bold text-text-primary">
            {impact.affectedRequestsPerMin.toLocaleString()}
          </div>
          <div className="text-[11px] text-text-muted">/min Affected</div>
        </div>
        <div className="rounded-lg bg-white/5 p-2.5">
          <div className="text-lg font-bold text-danger">{impact.errorRatePercent}%</div>
          <div className="text-[11px] text-text-muted">Error Rate</div>
        </div>
        <div className="rounded-lg bg-white/5 p-2.5">
          <div className="text-lg font-bold text-warning">~{impact.estRecoveryMinutes} min</div>
          <div className="text-[11px] text-text-muted">Est. Recovery</div>
        </div>
      </div>

      <div className="mt-4">
        <div className="mb-1.5 text-[12px] text-text-secondary">Affected Services</div>
        <div className="flex flex-wrap gap-1.5">
          {impact.affectedServices.slice(0, 3).map((service) => (
            <span key={service} className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-text-secondary">
              {service}
            </span>
          ))}
          {impact.affectedServices.length > 3 && (
            <span className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-text-muted">
              +{impact.affectedServices.length - 3} more
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-[12px]">
        <div>
          <div className="text-text-muted">Started</div>
          <div className="font-medium text-text-primary">{impact.started}</div>
        </div>
        <div>
          <div className="text-text-muted">Status</div>
          <div className="flex items-center gap-1 font-medium text-warning">
            <span className="h-1.5 w-1.5 rounded-full bg-warning" /> {impact.status}
          </div>
        </div>
        <div>
          <div className="text-text-muted">SRE On-call</div>
          <div className="font-medium text-text-primary">{impact.onCall}</div>
        </div>
      </div>
    </Card>
  );
}
