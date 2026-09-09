"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Card, { CardHeader } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import StatusDot from "@/components/ui/StatusDot";
import type { Incident } from "@/lib/mock-data";

export default function RecentIncidentsCard({ incidents }: { incidents: Incident[] }) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Recent Incidents"
        action={
          <Link href="/incidents" className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
            View all incidents <ArrowRight className="h-3 w-3" />
          </Link>
        }
      />
      {incidents.length === 0 && (
        <p className="flex-1 text-[13px] text-text-secondary">No incidents recorded yet.</p>
      )}
      <ul className="flex-1 space-y-1">
        {incidents.map((incident) => (
          <li key={incident.id}>
            <Link
              href={`/incidents/${incident.id}`}
              className="flex items-center gap-2.5 rounded-lg px-1.5 py-2 transition-colors hover:bg-white/5"
            >
              <StatusDot tone={incident.severity} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-text-primary">{incident.title}</p>
                <p className="text-[11px] text-text-muted">
                  {incident.id} · {incident.startedAgo}
                </p>
              </div>
              <Badge tone={incident.status === "resolved" ? "success" : incident.severity}>
                {incident.status}
              </Badge>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
