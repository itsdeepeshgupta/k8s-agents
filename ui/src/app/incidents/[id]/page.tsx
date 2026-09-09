"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Circle,
  Loader2,
  Sparkles,
} from "lucide-react";
import { getIncident, getInvestigations, updateIncidentStatus } from "@/lib/api";
import type { Incident, IncidentStatus, Investigation, StepStatus } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card, { CardHeader } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Tabs from "@/components/ui/Tabs";
import ProgressBar from "@/components/ui/ProgressBar";

type DetailTab = "timeline" | "logs" | "resources" | "alerts" | "changes";
type View = "business" | "technical";

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "done") return <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />;
  if (status === "in_progress") return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />;
  return <Circle className="h-4 w-4 shrink-0 text-text-muted" />;
}

export default function IncidentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { selectedCluster } = useCluster();
  const [incident, setIncident] = useState<Incident | null | undefined>(undefined);
  const [investigation, setInvestigation] = useState<Investigation | undefined>(undefined);
  const [view, setView] = useState<View>("technical");
  const [tab, setTab] = useState<DetailTab>("timeline");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getIncident(id, selectedCluster ?? undefined).then((data) => setIncident(data ?? null));
    getInvestigations().then((list) => setInvestigation(list.find((inv) => inv.incidentId === id)));
  }, [id, selectedCluster]);

  async function handleStatusChange(status: IncidentStatus) {
    if (!incident) return;
    setBusy(true);
    try {
      await updateIncidentStatus(incident.id, status);
      setIncident({ ...incident, status });
    } finally {
      setBusy(false);
    }
  }

  if (incident === undefined) {
    return <p className="text-sm text-text-secondary">Loading…</p>;
  }

  if (incident === null) {
    return (
      <Card className="text-center text-sm text-text-secondary">
        Incident {id} not found.{" "}
        <Link href="/incidents" className="text-primary hover:underline">
          Back to incidents
        </Link>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Link href="/incidents" className="flex items-center gap-1 text-[13px] text-text-secondary hover:text-text-primary">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to incidents
      </Link>

      {/* Header */}
      <Card>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Badge tone={incident.severity}>{incident.severity.toUpperCase()}</Badge>
              <Badge tone={incident.status === "resolved" ? "success" : "neutral"}>{incident.status}</Badge>
              <span className="text-[12px] text-text-muted">{incident.environment}</span>
            </div>
            <h1 className="text-xl font-semibold text-text-primary">{incident.title}</h1>
            <p className="mt-1 text-[13px] text-text-secondary">
              {incident.id} · Started {incident.startedAt} · Duration {incident.duration}
            </p>
          </div>
          <div className="flex gap-2">
            {incident.status !== "investigating" && incident.status !== "resolved" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStatusChange("investigating")}
                className="rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-text-secondary hover:border-border-hover hover:text-text-primary disabled:opacity-50"
              >
                Investigate
              </button>
            )}
            {incident.status !== "resolved" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStatusChange("resolved")}
                className="rounded-lg bg-primary px-3 py-2 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                Mark Resolved
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStatusChange("open")}
                className="rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-text-secondary hover:border-border-hover hover:text-text-primary disabled:opacity-50"
              >
                Reopen
              </button>
            )}
          </div>
        </div>
      </Card>

      {/* Two columns: details | AI RCA */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Incident Details"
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
                    {option}
                  </button>
                ))}
              </div>
            }
          />
          <p className="mb-4 text-[13px] leading-relaxed text-text-secondary">
            {view === "business" ? incident.businessTitle : incident.technicalDetail}
          </p>
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-text-muted">Trigger</dt>
              <dd className="text-text-primary">{incident.trigger}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-text-muted">Impact</dt>
              <dd className="text-text-primary">{incident.impact}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-text-muted">Affected Services</dt>
              <dd className="text-text-primary">{incident.affectedServices.join(", ")}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-text-muted">On-call</dt>
              <dd className="text-text-primary">{incident.onCall}</dd>
            </div>
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="AI Root Cause Analysis"
            badge={
              <span className="flex items-center gap-1 rounded-md bg-ai/15 px-2 py-0.5 text-[11px] font-semibold text-ai">
                <Sparkles className="h-3 w-3" />
                {incident.aiConfidence > 0 ? `${incident.aiConfidence}% Confidence` : "Pending analysis"}
              </span>
            }
          />
          <p className="mb-3 text-[13px] font-medium text-text-primary">{incident.rootCause}</p>

          <div className="mb-4">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Evidence
            </div>
            <ul className="space-y-1.5">
              {incident.evidence.map((item, index) => (
                <li key={index} className="flex items-start gap-2 text-[13px] text-text-secondary">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>

          {incident.alternativeCauses.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                Alternative Causes Considered
              </div>
              <ul className="space-y-1">
                {incident.alternativeCauses.map((alt) => (
                  <li key={alt.cause} className="flex items-center justify-between text-[12px] text-text-secondary">
                    <span>{alt.cause}</span>
                    <span className="text-text-muted">{alt.likelihood}% likely</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      {/* Investigation flow */}
      {investigation && (
        <Card>
          <CardHeader title="Investigation Flow" />
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {investigation.steps.map((step, index) => (
              <div key={step.label} className="flex items-center gap-1">
                <div className="flex flex-col items-center gap-1 px-2 text-center">
                  <StepIcon status={step.status} />
                  <span className="max-w-[90px] text-[11px] text-text-secondary">{step.label}</span>
                </div>
                {index < investigation.steps.length - 1 && (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                )}
              </div>
            ))}
          </div>
          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-[12px]">
              <span className="text-text-secondary">Overall Progress</span>
              <span className="font-semibold text-text-primary">{investigation.overallProgress}%</span>
            </div>
            <ProgressBar percent={investigation.overallProgress} tone="ai" />
          </div>
        </Card>
      )}

      {/* Tabs */}
      <Card>
        <div className="mb-4">
          <Tabs
            active={tab}
            onChange={(key) => setTab(key as DetailTab)}
            options={[
              { key: "timeline", label: "Timeline" },
              { key: "logs", label: "Logs" },
              { key: "resources", label: "Affected Resources" },
              { key: "alerts", label: "Related Alerts" },
              { key: "changes", label: "Change History" },
            ]}
          />
        </div>

        {tab === "timeline" && (
          <ol className="space-y-3 border-l border-border pl-4">
            {incident.timeline.map((entry, index) => (
              <li key={index}>
                <div className="text-[11px] text-text-muted">{entry.time}</div>
                <div className="text-[13px] font-medium text-text-primary">{entry.label}</div>
                {entry.detail && <div className="text-[12px] text-text-secondary">{entry.detail}</div>}
              </li>
            ))}
          </ol>
        )}

        {tab === "logs" && (
          <div className="space-y-1.5 font-mono text-[12px]">
            {incident.logs.length === 0 && <p className="text-text-secondary">No logs captured.</p>}
            {incident.logs.map((log, index) => (
              <div key={index} className="flex items-start gap-2 rounded px-2 py-1 hover:bg-white/5">
                <span className="shrink-0 text-text-muted">{log.timestamp}</span>
                <Badge tone={log.severity}>{log.severity}</Badge>
                <span className="text-text-secondary">{log.message}</span>
                <span className="ml-auto shrink-0 text-text-muted">{log.source}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "resources" && (
          <ul className="space-y-2">
            {incident.affectedResources.map((resource, index) => (
              <li key={index} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-[13px]">
                <Badge tone="neutral">{resource.kind}</Badge>
                <span className="text-text-primary">{resource.name}</span>
                {resource.namespace && <span className="text-text-muted">in {resource.namespace}</span>}
              </li>
            ))}
          </ul>
        )}

        {tab === "alerts" && (
          <ul className="space-y-2">
            {incident.relatedAlerts.length === 0 && <p className="text-sm text-text-secondary">No related alerts.</p>}
            {incident.relatedAlerts.map((alert) => (
              <li key={alert} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-[13px] text-text-primary">
                <AlertTriangle className="h-3.5 w-3.5 text-warning" /> {alert}
              </li>
            ))}
          </ul>
        )}

        {tab === "changes" && (
          <ul className="space-y-2">
            {incident.changeHistory.length === 0 && (
              <p className="text-sm text-text-secondary">No related changes recorded.</p>
            )}
            {incident.changeHistory.map((change, index) => (
              <li key={index} className="rounded-lg bg-white/5 px-3 py-2 text-[13px] text-text-primary">
                {change}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Recommended action */}
      <Card className="border-primary/30 bg-primary/5">
        <CardHeader
          title="Recommended Action"
          badge={<Badge tone={incident.recommendedAction.risk === "Low" ? "success" : "warning"}>{incident.recommendedAction.risk} Risk</Badge>}
        />
        <p className="mb-1 text-[13px] font-medium text-text-primary">{incident.recommendedAction.title}</p>
        <p className="mb-4 text-[13px] text-text-secondary">{incident.recommendedAction.description}</p>
        {incident.aiConfidence > 0 ? (
          <div className="flex gap-2">
            <Link
              href="/ai-actions"
              className="rounded-lg bg-success px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90"
            >
              Approve
            </Link>
            <button
              type="button"
              className="rounded-lg border border-danger/40 px-4 py-2 text-[13px] font-medium text-danger hover:bg-danger/10"
            >
              Reject
            </button>
          </div>
        ) : (
          <p className="text-[12px] text-text-muted">
            Nothing to approve yet — this needs the Remediation agent (Phase 1) to propose a fix.
          </p>
        )}
      </Card>
    </div>
  );
}
