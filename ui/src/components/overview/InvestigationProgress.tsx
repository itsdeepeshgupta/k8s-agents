"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Loader2 } from "lucide-react";
import Card, { CardHeader } from "@/components/ui/Card";
import ProgressBar from "@/components/ui/ProgressBar";
import type { Investigation, StepStatus } from "@/lib/mock-data";

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "done") return <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />;
  if (status === "in_progress") return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />;
  return <Circle className="h-4 w-4 shrink-0 text-text-muted" />;
}

const STATUS_LABEL: Record<StepStatus, string> = {
  done: "Completed",
  in_progress: "In Progress",
  pending: "Pending",
};

const STATUS_COLOR: Record<StepStatus, string> = {
  done: "text-success",
  in_progress: "text-primary",
  pending: "text-text-muted",
};

export default function InvestigationProgress({ investigation }: { investigation: Investigation | undefined }) {
  if (!investigation) {
    return (
      <Card className="flex h-full items-center justify-center text-sm text-text-secondary">
        No investigations in progress.
      </Card>
    );
  }

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="AI Investigation Progress"
        action={
          <Link href="/investigations" className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
            View all <ArrowRight className="h-3 w-3" />
          </Link>
        }
      />
      <p className="mb-3 text-[13px] text-text-secondary">
        Investigating: <span className="text-text-primary">{investigation.title}</span>
      </p>

      <ul className="flex-1 space-y-2.5">
        {investigation.steps.map((step) => (
          <li key={step.label} className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StepIcon status={step.status} />
              <span className="text-[13px] text-text-primary">{step.label}</span>
            </div>
            <span className={`text-[12px] font-medium ${STATUS_COLOR[step.status]}`}>
              {STATUS_LABEL[step.status]}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-4 border-t border-border pt-3">
        <div className="mb-1.5 flex items-center justify-between text-[12px]">
          <span className="text-text-secondary">Overall Progress</span>
          <span className="font-semibold text-text-primary">{investigation.overallProgress}%</span>
        </div>
        <ProgressBar percent={investigation.overallProgress} tone="ai" />
      </div>
    </Card>
  );
}
