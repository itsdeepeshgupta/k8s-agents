"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Card, { CardHeader } from "@/components/ui/Card";
import type { TimelineEvent } from "@/lib/mock-data";

const TONE_DOT: Record<TimelineEvent["tone"], string> = {
  neutral: "bg-primary",
  warning: "bg-warning",
  danger: "bg-danger",
};

const TONE_TEXT: Record<TimelineEvent["tone"], string> = {
  neutral: "text-text-primary",
  warning: "text-warning",
  danger: "text-danger",
};

export default function PlatformTimelineCard({ events }: { events: TimelineEvent[] }) {
  return (
    <Card>
      <CardHeader
        title="Platform Timeline"
        action={
          <Link href="/changes" className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
            View full timeline <ArrowRight className="h-3 w-3" />
          </Link>
        }
      />
      {events.length === 0 && <p className="text-[13px] text-text-secondary">No recent activity.</p>}
      <div className="overflow-x-auto pb-2">
        <div className="relative flex min-w-max gap-8 px-2 pt-2">
          {events.length > 0 && <div className="absolute left-4 right-4 top-[9px] h-px bg-border" />}
          {events.map((event, index) => (
            <div key={index} className="relative flex w-32 flex-col items-center text-center">
              <span className={`z-10 h-2.5 w-2.5 rounded-full ring-4 ring-card ${TONE_DOT[event.tone]}`} />
              <span className="mt-2 text-[11px] text-text-muted">{event.time}</span>
              <span className={`mt-1 text-[12px] font-medium ${TONE_TEXT[event.tone]}`}>{event.label}</span>
              <span className="mt-0.5 text-[11px] text-text-secondary">{event.detail}</span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
