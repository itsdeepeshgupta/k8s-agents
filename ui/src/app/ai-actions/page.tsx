"use client";

import { useEffect, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { getAiActions } from "@/lib/api";
import { ACTION_LIFECYCLE_STAGES, type ActionLifecycleStage, type AiAction } from "@/lib/mock-data";
import Card, { CardHeader } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";

function LifecycleTrack({ stage }: { stage: ActionLifecycleStage }) {
  const currentIndex = ACTION_LIFECYCLE_STAGES.findIndex((s) => s.key === stage);
  return (
    <div className="flex items-center overflow-x-auto pb-1">
      {ACTION_LIFECYCLE_STAGES.map((entry, index) => {
        const done = index < currentIndex;
        const active = index === currentIndex;
        return (
          <div key={entry.key} className="flex items-center">
            <div
              className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ${
                active
                  ? "bg-primary text-white"
                  : done
                    ? "bg-success/15 text-success"
                    : "bg-white/5 text-text-muted"
              }`}
            >
              {entry.label}
            </div>
            {index < ACTION_LIFECYCLE_STAGES.length - 1 && (
              <ChevronRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" />
            )}
          </div>
        );
      })}
    </div>
  );
}

function ActionCard({ action, onDecision }: { action: AiAction; onDecision: (id: string, stage: ActionLifecycleStage) => void }) {
  const pending = action.stage === "suggested" || action.stage === "awaiting_approval";

  return (
    <Card>
      <CardHeader
        title={action.recommendation}
        badge={<Badge tone={action.risk === "Low" ? "success" : action.risk === "Medium" ? "warning" : "critical"}>{action.risk} Risk</Badge>}
      />
      <p className="mb-3 text-[13px] text-text-secondary">{action.problem}</p>

      <div className="mb-3 grid grid-cols-2 gap-3 text-[13px]">
        <div className="rounded-lg bg-white/5 p-2.5">
          <div className="text-[11px] text-text-muted">Current</div>
          <div className="text-text-primary">{action.currentValue}</div>
        </div>
        <div className="rounded-lg bg-success/10 p-2.5">
          <div className="text-[11px] text-text-muted">Recommended</div>
          <div className="text-success">{action.recommendedValue}</div>
        </div>
      </div>

      <div className="mb-4 space-y-1 text-[12px] text-text-secondary">
        <div>
          <span className="text-text-muted">Impact: </span>
          {action.impact}
        </div>
        <div>
          <span className="text-text-muted">Rollback: </span>
          {action.rollback}
        </div>
      </div>

      <div className="mb-4">
        <LifecycleTrack stage={action.stage} />
      </div>

      {pending && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onDecision(action.id, "approved")}
            className="flex items-center gap-1.5 rounded-lg bg-success px-3 py-2 text-[13px] font-semibold text-white hover:opacity-90"
          >
            <Check className="h-3.5 w-3.5" /> Approve
          </button>
          <button
            type="button"
            onClick={() => onDecision(action.id, "suggested")}
            className="flex items-center gap-1.5 rounded-lg border border-danger/40 px-3 py-2 text-[13px] font-medium text-danger hover:bg-danger/10"
          >
            <X className="h-3.5 w-3.5" /> Reject
          </button>
        </div>
      )}
    </Card>
  );
}

export default function AiActionsPage() {
  const [actions, setActions] = useState<AiAction[]>([]);

  useEffect(() => {
    getAiActions().then(setActions);
  }, []);

  function handleDecision(id: string, stage: ActionLifecycleStage) {
    setActions((prev) => prev.map((action) => (action.id === id ? { ...action, stage } : action)));
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {actions.map((action) => (
        <ActionCard key={action.id} action={action} onDecision={handleDecision} />
      ))}
      {actions.length === 0 && <p className="text-sm text-text-secondary">No AI actions right now.</p>}
    </div>
  );
}
