export type DotTone = "critical" | "warning" | "info" | "success" | "neutral";

const TONE_COLORS: Record<DotTone, string> = {
  critical: "bg-danger",
  warning: "bg-warning",
  info: "bg-info-soft",
  success: "bg-success",
  neutral: "bg-text-muted",
};

export default function StatusDot({
  tone = "neutral",
  pulse = false,
  className = "",
}: {
  tone?: DotTone;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${TONE_COLORS[tone]} ${pulse ? "animate-pulse" : ""} ${className}`}
    />
  );
}
