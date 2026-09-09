"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { getPostmortems } from "@/lib/api";
import type { Postmortem } from "@/lib/mock-data";
import Card, { CardHeader } from "@/components/ui/Card";

function PostmortemCard({ postmortem }: { postmortem: Postmortem }) {
  return (
    <Card>
      <CardHeader
        title={postmortem.title}
        action={
          <Link href={`/incidents/${postmortem.incidentId}`} className="text-[12px] font-medium text-primary hover:underline">
            View incident
          </Link>
        }
      />
      <div className="mb-4 grid grid-cols-4 gap-2 text-center">
        <div className="rounded-lg bg-white/5 p-2">
          <div className="text-lg font-bold text-text-primary">{postmortem.durationMinutes}m</div>
          <div className="text-[10px] text-text-muted">Duration</div>
        </div>
        <div className="rounded-lg bg-white/5 p-2">
          <div className="text-lg font-bold text-text-primary">{postmortem.mttdMinutes}m</div>
          <div className="text-[10px] text-text-muted">MTTD</div>
        </div>
        <div className="rounded-lg bg-white/5 p-2">
          <div className="text-lg font-bold text-text-primary">{postmortem.mttrMinutes}m</div>
          <div className="text-[10px] text-text-muted">MTTR</div>
        </div>
        <div className="rounded-lg bg-white/5 p-2">
          <div className="text-lg font-bold text-text-primary">{postmortem.timeToResolveMinutes}m</div>
          <div className="text-[10px] text-text-muted">To Resolve</div>
        </div>
      </div>

      <div className="mb-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">Summary</div>
        <p className="text-[13px] text-text-secondary">{postmortem.summary}</p>
      </div>

      <div className="mb-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">Root Cause</div>
        <p className="text-[13px] text-text-secondary">{postmortem.rootCause}</p>
      </div>

      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
          Preventive Recommendations
        </div>
        <ul className="list-inside list-disc space-y-1 text-[13px] text-text-secondary">
          {postmortem.recommendations.map((rec, index) => (
            <li key={index}>{rec}</li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

export default function PostmortemsPage() {
  const [postmortems, setPostmortems] = useState<Postmortem[]>([]);

  useEffect(() => {
    getPostmortems().then(setPostmortems);
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg bg-ai px-3 py-2 text-[13px] font-semibold text-white hover:opacity-90"
        >
          <Sparkles className="h-3.5 w-3.5" /> Generate Postmortem
        </button>
      </div>
      <div className="space-y-4">
        {postmortems.map((postmortem) => (
          <PostmortemCard key={postmortem.id} postmortem={postmortem} />
        ))}
        {postmortems.length === 0 && <p className="text-sm text-text-secondary">No postmortems yet.</p>}
      </div>
    </div>
  );
}
