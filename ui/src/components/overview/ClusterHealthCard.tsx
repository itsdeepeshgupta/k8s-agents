"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import Card from "@/components/ui/Card";
import HealthRing from "@/components/ui/HealthRing";
import type { HealthCheck } from "@/lib/mock-data";

export default function ClusterHealthCard({
  score,
  status,
  checks,
  explanation,
}: {
  score: number;
  status: string;
  checks: HealthCheck[];
  explanation: string;
}) {
  const [showExplanation, setShowExplanation] = useState(false);

  return (
    <Card className="flex h-full flex-col">
      <h3 className="mb-4 text-[15px] font-semibold text-text-primary">Cluster Health</h3>
      <div className="flex flex-1 items-center gap-5">
        <HealthRing score={score} label={status} />
        <ul className="flex-1 space-y-1.5">
          {checks.map((check) => (
            <li key={check.label} className="flex items-center gap-2 text-[13px]">
              {check.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
              )}
              <span className={check.ok ? "text-text-secondary" : "text-text-primary"}>{check.label}</span>
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={() => setShowExplanation((v) => !v)}
        className="mt-3 text-left text-[12px] font-medium text-primary hover:underline"
      >
        Why is my score {score}?
      </button>
      {showExplanation && (
        <p className="mt-2 rounded-lg bg-white/5 p-2.5 text-[12px] leading-relaxed text-text-secondary">
          {explanation}
        </p>
      )}
    </Card>
  );
}
