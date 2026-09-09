"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import Card, { CardHeader } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import type { Incident } from "@/lib/mock-data";

function IncidentRow({ incident, compact }: { incident: Incident; compact?: boolean }) {
  return (
    <div className={`rounded-lg border border-border bg-surface p-3 ${compact ? "" : "p-4"}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <Badge tone={incident.severity}>{incident.severity.toUpperCase()}</Badge>
        <span className="text-[11px] text-text-muted">{incident.startedAgo}</span>
      </div>
      <p className="text-[13px] font-medium text-text-primary">{incident.businessTitle}</p>
      <p className="mt-0.5 text-[12px] text-text-secondary">{incident.technicalDetail}</p>
      {!compact && (
        <>
          <div className="mt-2 flex items-center gap-1.5 rounded-md bg-ai/10 px-2 py-1.5 text-[12px] text-ai">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>
              Root Cause: {incident.rootCause} · AI Confidence {incident.aiConfidence}%
            </span>
          </div>
          <div className="mt-3 flex gap-2">
            <Link
              href={`/incidents/${incident.id}`}
              className="rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90"
            >
              Investigate
            </Link>
            <Link
              href={`/incidents/${incident.id}`}
              className="rounded-lg border border-border px-3 py-1.5 text-[12px] font-medium text-text-secondary hover:border-border-hover hover:text-text-primary"
            >
              Review
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

export default function IncidentCenter({ incidents }: { incidents: Incident[] }) {
  const active = incidents.filter((incident) => incident.status !== "resolved");
  const critical = active.filter((i) => i.severity === "critical");
  const others = active.filter((i) => i.severity !== "critical");
  const investigationsInProgress = active.filter((i) => i.status === "investigating").length;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="AI Incident Center"
        badge={<Badge tone="critical">{active.length} Active</Badge>}
        action={
          <Link href="/incidents" className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
            View all incidents <ArrowRight className="h-3 w-3" />
          </Link>
        }
      />

      <div className="flex-1 space-y-2.5 overflow-y-auto">
        {active.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-6 text-center">
            <CheckCircle2 className="h-6 w-6 text-success" />
            <p className="text-[13px] font-medium text-text-primary">No active incidents</p>
            <p className="text-[12px] text-text-secondary">Cluster is healthy right now.</p>
          </div>
        ) : (
          <>
            {critical.map((incident) => (
              <IncidentRow key={incident.id} incident={incident} />
            ))}
            {others.map((incident) => (
              <IncidentRow key={incident.id} incident={incident} compact />
            ))}
          </>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
        <div>
          <div className="text-lg font-bold text-text-primary">{investigationsInProgress}</div>
          <div className="text-[11px] text-text-muted">Investigations In Progress</div>
        </div>
        <div>
          <div className="text-lg font-bold text-text-primary">0</div>
          <div className="text-[11px] text-text-muted">Actions Awaiting Approval</div>
        </div>
        <div>
          <div className="flex items-center justify-center gap-1 text-[12px] font-semibold text-text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-text-muted" /> Disabled
          </div>
          <div className="text-[11px] text-text-muted">Auto-remediations</div>
        </div>
      </div>
    </Card>
  );
}
