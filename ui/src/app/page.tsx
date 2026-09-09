"use client";

import { useEffect, useState } from "react";
import {
  getBusinessImpact,
  getChanges,
  getClusterHealth,
  getInvestigations,
  getKpiSparklines,
  getPlatformTimeline,
  getResourceHealth,
  listIncidents,
  type ClusterHealthView,
  type Incident,
  type Investigation,
  type ChangeEntry,
  type TimelineEvent,
} from "@/lib/api";
import { useCluster } from "@/lib/ClusterContext";
import ClusterHealthCard from "@/components/overview/ClusterHealthCard";
import KpiRow from "@/components/overview/KpiRow";
import IncidentCenter from "@/components/overview/IncidentCenter";
import InvestigationProgress from "@/components/overview/InvestigationProgress";
import BusinessImpactCard from "@/components/overview/BusinessImpactCard";
import WhatChangedCard from "@/components/overview/WhatChangedCard";
import ResourceHealthGrid from "@/components/overview/ResourceHealthGrid";
import RecentIncidentsCard from "@/components/overview/RecentIncidentsCard";
import PlatformTimelineCard from "@/components/overview/PlatformTimelineCard";

type ResourceHealth = Awaited<ReturnType<typeof getResourceHealth>>;
type BusinessImpact = Awaited<ReturnType<typeof getBusinessImpact>>;

export default function OverviewPage() {
  const { selectedCluster, loading: clusterLoading } = useCluster();
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<ClusterHealthView | null>(null);
  const [sparklines, setSparklines] = useState<Record<string, number[]> | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [businessImpact, setBusinessImpact] = useState<BusinessImpact>(null);
  const [changes, setChanges] = useState<ChangeEntry[]>([]);
  const [resources, setResources] = useState<ResourceHealth | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);

  useEffect(() => {
    if (clusterLoading) return;
    let cancelled = false;
    setLoading(true);

    (async () => {
      const clusterHealth = await getClusterHealth(selectedCluster ?? undefined);
      if (cancelled) return;
      setHealth(clusterHealth);

      const [sparks, incidentList, investigationList, impact, changeList, resourceHealth, timelineEvents] =
        await Promise.all([
          getKpiSparklines(clusterHealth.counts),
          listIncidents(selectedCluster ?? undefined),
          getInvestigations(),
          getBusinessImpact(),
          getChanges(selectedCluster ?? undefined),
          getResourceHealth(selectedCluster ?? undefined),
          getPlatformTimeline(selectedCluster ?? undefined),
        ]);
      if (cancelled) return;
      setSparklines(sparks);
      setIncidents(incidentList);
      setInvestigations(investigationList);
      setBusinessImpact(impact);
      setChanges(changeList);
      setResources(resourceHealth);
      setTimeline(timelineEvents);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedCluster, clusterLoading]);

  if (loading || !health || !sparklines || !resources) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-text-secondary">
        Loading cluster data…
      </div>
    );
  }

  const primaryInvestigation = investigations[0];

  return (
    <div className="space-y-5">
      {!health.connected && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-[13px] text-warning">
          Can&apos;t reach the API Gateway. Showing zeros, not a demo scenario — start the backend
          (uvicorn services.api_gateway.main:app --reload) to see real cluster data.
        </div>
      )}

      {/* Row 1 — Cluster Health + KPIs. items-start: without it, KpiRow's
          cell stretches to match ClusterHealthCard's (taller) height, and
          every small KPI card stretches with it, leaving dead space below
          each sparkline. */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_1fr]">
        <ClusterHealthCard
          score={health.score}
          status={health.status}
          checks={health.checks}
          explanation={health.scoreExplanation}
        />
        <KpiRow counts={health.counts} sparklines={sparklines} />
      </div>

      {/* Row 2 — Incident Center | Investigation Progress | Business Impact */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <IncidentCenter incidents={incidents} />
        <InvestigationProgress investigation={primaryInvestigation} />
        <BusinessImpactCard impact={businessImpact} />
      </div>

      {/* Row 3 — What Changed | Resource Health | Recent Incidents */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <WhatChangedCard changes={changes} />
        <ResourceHealthGrid resources={resources} />
        <RecentIncidentsCard incidents={incidents.slice(0, 3)} />
      </div>

      {/* Row 4 — Platform Timeline */}
      <PlatformTimelineCard events={timeline} />
    </div>
  );
}
