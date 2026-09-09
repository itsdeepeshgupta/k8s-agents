import type { ReactNode } from "react";

export type BadgeTone = "critical" | "warning" | "info" | "success" | "ai" | "neutral";

const TONE_CLASSES: Record<BadgeTone, string> = {
  critical: "bg-danger/15 text-danger border-danger/30",
  warning: "bg-warning/15 text-warning border-warning/30",
  info: "bg-info-soft/15 text-info-soft border-info-soft/30",
  success: "bg-success/15 text-success border-success/30",
  ai: "bg-ai/15 text-ai border-ai/30",
  neutral: "bg-white/5 text-text-secondary border-border",
};

export default function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function severityTone(severity: "critical" | "warning" | "info"): BadgeTone {
  return severity;
}
