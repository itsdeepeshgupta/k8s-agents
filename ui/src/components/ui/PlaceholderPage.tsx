import type { LucideIcon } from "lucide-react";
import Card from "./Card";

export default function PlaceholderPage({
  icon: Icon,
  title,
  description,
  willDisplay,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  willDisplay: string;
}) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">{title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{description}</p>
      </div>
      <Card className="flex flex-col items-center justify-center py-16 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-white/5">
          <Icon className="h-6 w-6 text-text-muted" />
        </div>
        <p className="max-w-sm text-sm text-text-secondary">
          This page will display {willDisplay} when connected to the backend.
        </p>
      </Card>
    </div>
  );
}
