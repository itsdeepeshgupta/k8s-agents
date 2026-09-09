"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, Loader2 } from "lucide-react";
import { getInvestigations } from "@/lib/api";
import type { Investigation, StepStatus } from "@/lib/mock-data";
import Card, { CardHeader } from "@/components/ui/Card";
import ProgressBar from "@/components/ui/ProgressBar";

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "done") return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />;
  if (status === "in_progress") return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />;
  return <Circle className="h-3.5 w-3.5 shrink-0 text-text-muted" />;
}

function InvestigationCard({ investigation }: { investigation: Investigation }) {
  return (
    <Card>
      <CardHeader
        title={investigation.title}
        action={
          <Link
            href={`/incidents/${investigation.incidentId}`}
            className="text-[12px] font-medium text-primary hover:underline"
          >
            View incident
          </Link>
        }
      />
      <ul className="mb-4 space-y-2">
        {investigation.steps.map((step) => (
          <li key={step.label} className="flex items-center gap-2 text-[13px] text-text-secondary">
            <StepIcon status={step.status} />
            {step.label}
          </li>
        ))}
      </ul>
      <div className="mb-1.5 flex items-center justify-between text-[12px]">
        <span className="text-text-secondary">Overall Progress</span>
        <span className="font-semibold text-text-primary">{investigation.overallProgress}%</span>
      </div>
      <ProgressBar percent={investigation.overallProgress} tone="ai" />
    </Card>
  );
}

export default function InvestigationsPage() {
  const [investigations, setInvestigations] = useState<Investigation[]>([]);

  useEffect(() => {
    getInvestigations().then(setInvestigations);
  }, []);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {investigations.map((investigation) => (
        <InvestigationCard key={investigation.id} investigation={investigation} />
      ))}
      {investigations.length === 0 && (
        <p className="text-sm text-text-secondary">No investigations in progress.</p>
      )}
    </div>
  );
}
