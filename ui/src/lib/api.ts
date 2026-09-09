/**
 * Data facade for every page.
 *
 * Functions with a real backend endpoint (clusters, cluster health,
 * incidents, events, node/pod/cluster metrics) call it directly and, if the
 * API Gateway is unreachable or a real value is genuinely absent, return an
 * honest empty/zeroed shape rather than a fabricated demo scenario. A
 * healthy or idle cluster is expected to show zero incidents, zero degraded
 * deployments, etc. — that is real information, not a fallback to hide.
 *
 * Pods/Nodes/Namespaces/Deployments/DaemonSets have no dedicated list
 * endpoint yet, but the Watcher already writes every resource's full object
 * into cluster_events (see schemas/events.py's `raw_object`). These
 * functions derive "current state" client-side from that event log — the
 * same DISTINCT-ON-latest-event-per-resource pattern the API Gateway itself
 * uses server-side for /cluster/health — instead of reading mock-data.ts.
 *
 * Investigations, AI Actions, Business Impact, Logs, SLOs, and Postmortems
 * have no backend at all yet (their agents are Phase 1+ per CLAUDE.md) —
 * those return empty/null so pages show their existing "no data" states
 * instead of an invented scenario.
 */

import * as mock from "./mock-data";

export type {
  Severity,
  IncidentStatus,
  Incident,
  TimelineEntry,
  EvidenceItem,
  Investigation,
  InvestigationStep,
  StepStatus,
  ChangeEntry,
  ChangeType,
  TimelineEvent,
  AiAction,
  ActionLifecycleStage,
  MockPod as Pod,
  MockNode as Node,
  MockNamespace as Namespace,
  MockDeployment as Deployment,
  NodeCondition,
  LogEntry,
  Postmortem,
  ResourceMetric,
} from "./mock-data";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8000/ws/events";

export { WS_URL };

async function apiFetch<T>(
  path: string,
  params?: Record<string, string | number | undefined>
): Promise<T> {
  const url = new URL(`${API_BASE_URL}/api/v1${path}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
  }
  const res = await fetch(url.toString(), { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`API request failed: ${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

function ageFrom(iso: string | undefined | null): string {
  if (!iso) return "—";
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return "—";
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function relativeTime(iso: string | undefined | null): string {
  if (!iso) return "—";
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return "—";
  const mins = Math.max(0, Math.round(diffMs / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// Clusters — GET /api/v1/clusters (one row per Watcher instance's cluster_id)
// ---------------------------------------------------------------------------

export interface ClusterSummary {
  cluster_id: string;
  event_count: number;
  last_seen: string | null;
}

export async function getClusters(): Promise<ClusterSummary[]> {
  try {
    return await apiFetch<ClusterSummary[]>("/clusters");
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Cluster health — GET /api/v1/cluster/health
// ---------------------------------------------------------------------------

export interface ClusterHealthView {
  score: number;
  status: string;
  checks: mock.HealthCheck[];
  scoreExplanation: string;
  counts: typeof mock.COUNTS;
  namespaceList: string[];
  connected: boolean;
}

interface RawNodeHealth {
  name: string;
  ready: boolean;
}

interface RawClusterHealth {
  total_nodes: number;
  ready_nodes: number;
  nodes: RawNodeHealth[];
  total_pods: number;
  running_pods: number;
  pending_pods: number;
  failed_pods: number;
  unhealthy_pods: number;
  total_deployments: number;
  healthy_deployments: number;
  degraded_deployments: number;
  total_namespaces: number;
  namespaces: string[];
  open_incidents_count: Partial<Record<mock.Severity, number>>;
  health_score: number;
}

function deriveHealthChecks(raw: RawClusterHealth): mock.HealthCheck[] {
  const openIncidents = Object.values(raw.open_incidents_count ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  return [
    {
      label: raw.ready_nodes === raw.total_nodes ? "All nodes ready" : `${raw.total_nodes - raw.ready_nodes} node(s) not ready`,
      ok: raw.ready_nodes === raw.total_nodes,
    },
    {
      label: raw.failed_pods === 0 ? "No failed pods" : `${raw.failed_pods} failed pod(s)`,
      ok: raw.failed_pods === 0,
    },
    {
      label: raw.unhealthy_pods === 0 ? "No crash-looping pods" : `${raw.unhealthy_pods} crash-looping pod(s)`,
      ok: raw.unhealthy_pods === 0,
    },
    {
      label: raw.degraded_deployments === 0 ? "All deployments healthy" : `${raw.degraded_deployments} degraded deployment(s)`,
      ok: raw.degraded_deployments === 0,
    },
    {
      label: openIncidents === 0 ? "No open incidents" : `${openIncidents} open incident(s)`,
      ok: openIncidents === 0,
    },
  ];
}

function scoreExplanationFor(raw: RawClusterHealth): string {
  const critical = raw.open_incidents_count?.critical ?? 0;
  const warning = raw.open_incidents_count?.warning ?? 0;
  const info = raw.open_incidents_count?.info ?? 0;
  return (
    "Score starts at 100 and subtracts weighted penalties per open incident " +
    "(critical -20, warning -10, info -3) and per degraded resource. Currently: " +
    `${critical} critical, ${warning} warning, ${info} info open incident(s), ` +
    `${raw.degraded_deployments} degraded deployment(s), ${raw.unhealthy_pods} unhealthy pod(s) ` +
    `→ ${raw.health_score}/100.`
  );
}

const DISCONNECTED_HEALTH: ClusterHealthView = {
  score: 0,
  status: "Unknown",
  checks: [{ label: "Not connected to the API Gateway", ok: false }],
  scoreExplanation:
    "Unable to reach the API Gateway. Start it (uvicorn services.api_gateway.main:app --reload) and confirm " +
    "NEXT_PUBLIC_API_BASE_URL points at it, then reload.",
  counts: {
    nodes: { total: 0, healthy: 0 },
    pods: { total: 0, running: 0, pending: 0, failed: 0 },
    deployments: { total: 0, healthy: 0, degraded: 0 },
    namespaces: { total: 0, active: 0, terminating: 0 },
    alerts: { total: 0, critical: 0, warning: 0 },
    incidents: { active: 0 },
  },
  namespaceList: [],
  connected: false,
};

export async function getClusterHealth(clusterId?: string): Promise<ClusterHealthView> {
  try {
    const raw = await apiFetch<RawClusterHealth>("/cluster/health", { cluster_id: clusterId });
    const alertsTotal = Object.values(raw.open_incidents_count ?? {}).reduce((a, b) => a + (b ?? 0), 0);
    return {
      score: raw.health_score,
      status: raw.health_score > 80 ? "Healthy" : raw.health_score > 50 ? "Degraded" : "Unhealthy",
      checks: deriveHealthChecks(raw),
      scoreExplanation: scoreExplanationFor(raw),
      counts: {
        nodes: { total: raw.total_nodes, healthy: raw.ready_nodes },
        pods: {
          total: raw.total_pods,
          running: Math.max(0, raw.running_pods - raw.unhealthy_pods),
          pending: raw.pending_pods,
          failed: raw.failed_pods,
        },
        deployments: {
          total: raw.total_deployments,
          healthy: raw.healthy_deployments,
          degraded: raw.degraded_deployments,
        },
        namespaces: { total: raw.total_namespaces, active: raw.total_namespaces, terminating: 0 },
        alerts: {
          total: alertsTotal,
          critical: raw.open_incidents_count?.critical ?? 0,
          warning: raw.open_incidents_count?.warning ?? 0,
        },
        incidents: { active: alertsTotal },
      },
      namespaceList: raw.namespaces,
      connected: true,
    };
  } catch {
    return DISCONNECTED_HEALTH;
  }
}

// ---------------------------------------------------------------------------
// Incidents — GET/PATCH /api/v1/incidents
// ---------------------------------------------------------------------------

interface RawIncident {
  id: string;
  cluster_id: string;
  incident_type: string;
  severity: mock.Severity;
  resource_kind: string;
  resource_name: string;
  resource_namespace: string | null;
  status: mock.IncidentStatus;
  title: string;
  evidence: Record<string, unknown>[];
  detected_at: string;
  resolved_at: string | null;
}

function adaptRawIncident(raw: RawIncident): mock.Incident {
  const resource = raw.resource_namespace
    ? `${raw.resource_kind}/${raw.resource_name} in ${raw.resource_namespace}`
    : `${raw.resource_kind}/${raw.resource_name}`;
  return {
    id: raw.id,
    title: raw.title,
    businessTitle: raw.title,
    technicalDetail: `${raw.incident_type} on ${resource}`,
    severity: raw.severity,
    status: raw.status,
    aiConfidence: 0,
    startedAt: new Date(raw.detected_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    startedAgo: relativeTime(raw.detected_at),
    duration: relativeTime(raw.detected_at).replace(" ago", ""),
    environment: raw.cluster_id,
    rootCause: "Pending AI analysis — the Root Cause Analysis agent arrives in Phase 1.",
    trigger: "—",
    impact: raw.severity === "critical" ? "High" : raw.severity === "warning" ? "Medium" : "Low",
    affectedRequestsPerMin: 0,
    errorRatePercent: 0,
    estRecoveryMinutes: 0,
    affectedServices: [resource],
    onCall: "SRE Team",
    timeline: [{ time: raw.detected_at, label: "Detected", detail: raw.title }],
    evidence: raw.evidence.map((item) => ({ label: JSON.stringify(item), confirmed: true })),
    alternativeCauses: [],
    recommendedAction: {
      title: "No automated recommendation yet",
      description: "Remediation recommendations arrive with the Remediation agent in Phase 1.",
      risk: "Low",
    },
    logs: [],
    affectedResources: [
      { kind: raw.resource_kind, name: raw.resource_name, namespace: raw.resource_namespace ?? "" },
    ],
    relatedAlerts: [],
    changeHistory: [],
  };
}

export async function listIncidents(clusterId?: string): Promise<mock.Incident[]> {
  try {
    const raw = await apiFetch<RawIncident[]>("/incidents", { limit: 100, cluster_id: clusterId });
    return raw.map(adaptRawIncident);
  } catch {
    return [];
  }
}

export async function getIncident(id: string, clusterId?: string): Promise<mock.Incident | undefined> {
  try {
    const raw = await apiFetch<RawIncident>(`/incidents/${id}`, { cluster_id: clusterId });
    return adaptRawIncident(raw);
  } catch {
    return undefined;
  }
}

export async function updateIncidentStatus(
  id: string,
  status: mock.IncidentStatus
): Promise<{ ok: boolean }> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/incidents/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
      signal: AbortSignal.timeout(5000),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

// ---------------------------------------------------------------------------
// Live event feed — GET /api/v1/events + WebSocket
// ---------------------------------------------------------------------------

export interface LiveEvent {
  id: string;
  event_type: "ADDED" | "MODIFIED" | "DELETED";
  resource_kind: string;
  resource_name: string;
  resource_namespace: string | null;
  timestamp: string;
}

export async function listEvents(limit = 20, clusterId?: string): Promise<LiveEvent[]> {
  try {
    return await apiFetch<LiveEvent[]>("/events", { limit, cluster_id: clusterId });
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Resource snapshots — derived client-side from the raw event log, the same
// "latest event per resource" reduction the API Gateway does in SQL.
// ---------------------------------------------------------------------------

interface RawResourceEvent {
  event_type: "ADDED" | "MODIFIED" | "DELETED";
  resource_kind: string;
  resource_name: string;
  resource_namespace: string | null;
  resource_status: Record<string, unknown> | null;
  raw_object: Record<string, any>;
  timestamp: string;
}

async function getLatestResourceState(kind: string, clusterId?: string): Promise<RawResourceEvent[]> {
  try {
    const events = await apiFetch<RawResourceEvent[]>("/events", {
      resource_kind: kind,
      limit: 1000,
      cluster_id: clusterId,
    });
    // `/events` is already ORDER BY timestamp DESC, so the first occurrence
    // per (namespace, name) is the latest — the same as the server's
    // DISTINCT ON pattern, just done client-side.
    const latest = new Map<string, RawResourceEvent>();
    for (const event of events) {
      const key = `${event.resource_namespace ?? ""}/${event.resource_name}`;
      if (!latest.has(key)) latest.set(key, event);
    }
    return Array.from(latest.values()).filter((event) => event.event_type !== "DELETED");
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Node/pod/cluster resource metrics — real Prometheus-backed endpoints
// ---------------------------------------------------------------------------

export interface NodeMetricsSummary {
  name: string;
  cpu_percent: number | null;
  memory_percent: number | null;
  disk_percent: number | null;
}

export async function getNodeMetrics(clusterId?: string): Promise<NodeMetricsSummary[]> {
  try {
    return await apiFetch<NodeMetricsSummary[]>("/metrics/nodes", { cluster_id: clusterId });
  } catch {
    return [];
  }
}

export interface PodMetricsSummary {
  namespace: string;
  pod: string;
  cpu_cores: number;
  memory_bytes: number;
}

export async function getPodMetrics(limit = 100, clusterId?: string): Promise<PodMetricsSummary[]> {
  try {
    return await apiFetch<PodMetricsSummary[]>("/metrics/pods", { limit, cluster_id: clusterId });
  } catch {
    return [];
  }
}

export interface ClusterResourceMetrics {
  cpu_percent: number | null;
  memory_percent: number | null;
  network_mbps: number | null;
  storage_percent: number | null;
}

export async function getClusterResourceMetrics(clusterId?: string): Promise<ClusterResourceMetrics> {
  try {
    return await apiFetch<ClusterResourceMetrics>("/metrics/cluster", { cluster_id: clusterId });
  } catch {
    return { cpu_percent: null, memory_percent: null, network_mbps: null, storage_percent: null };
  }
}

export interface MetricPoint {
  timestamp: number;
  value: number;
}

interface ClusterResourceMetricsHistory {
  cpu: MetricPoint[];
  memory: MetricPoint[];
  network: MetricPoint[];
  storage: MetricPoint[];
}

async function getClusterResourceMetricsHistory(
  minutes = 60,
  clusterId?: string
): Promise<ClusterResourceMetricsHistory> {
  try {
    return await apiFetch<ClusterResourceMetricsHistory>("/metrics/cluster/history", {
      minutes,
      cluster_id: clusterId,
    });
  } catch {
    return { cpu: [], memory: [], network: [], storage: [] };
  }
}

// ---------------------------------------------------------------------------
// Overview page support
// ---------------------------------------------------------------------------

function flatSparkline(value: number, points = 12): number[] {
  return Array.from({ length: points }, () => Math.round(value));
}

export async function getKpiSparklines(counts: typeof mock.COUNTS) {
  return {
    nodes: flatSparkline(counts.nodes.total),
    pods: flatSparkline(counts.pods.total),
    deployments: flatSparkline(counts.deployments.total),
    namespaces: flatSparkline(counts.namespaces.total),
    alerts: flatSparkline(counts.alerts.total),
  };
}

function toResourceMetric(label: string, percent: number | null, series: MetricPoint[]): mock.ResourceMetric {
  const values = series.map((p) => p.value);
  const avg = values.length ? Math.round(values.reduce((a, v) => a + v, 0) / values.length) : null;
  const roundedPercent = percent === null ? 0 : Math.round(percent);
  return {
    label,
    percent: roundedPercent,
    current: percent === null ? "—" : `${roundedPercent}%`,
    capacity: "—",
    avg: avg === null ? "—" : `${avg}%`,
    series: values,
  };
}

export async function getResourceHealth(clusterId?: string, minutes = 60) {
  const [current, history] = await Promise.all([
    getClusterResourceMetrics(clusterId),
    getClusterResourceMetricsHistory(minutes, clusterId),
  ]);
  const network = toResourceMetric(
    "Network I/O",
    current.network_mbps === null ? null : Math.min(100, current.network_mbps),
    history.network
  );
  return {
    cpu: toResourceMetric("CPU Usage", current.cpu_percent, history.cpu),
    memory: toResourceMetric("Memory Usage", current.memory_percent, history.memory),
    network: {
      ...network,
      current: current.network_mbps === null ? "—" : `${current.network_mbps.toFixed(1)} Mbps`,
    },
    storage: toResourceMetric("Storage Usage", current.storage_percent, history.storage),
  };
}

// No Business Impact / APM agent exists yet — this platform doesn't collect
// request-level metrics, so there is no real source for "affected
// requests/min" or "error rate %". Returning null lets the card show an
// honest "not available" state instead of an invented scenario.
export async function getBusinessImpact(): Promise<typeof mock.BUSINESS_IMPACT | null> {
  return null;
}

// No RCA agent exists yet (Phase 1) — always empty until it's built.
export async function getInvestigations(): Promise<mock.Investigation[]> {
  return [];
}

export async function getChanges(clusterId?: string): Promise<mock.ChangeEntry[]> {
  const deployEvents = await getLatestResourceState("Deployment", clusterId);
  const entries: mock.ChangeEntry[] = deployEvents
    .map((event) => ({
      time: relativeTime(event.timestamp),
      timestamp: event.timestamp,
      type: "deployment" as const,
      title: `${event.resource_name} ${event.event_type === "ADDED" ? "created" : "updated"}`,
      detail: event.resource_namespace ? `in ${event.resource_namespace}` : "cluster-scoped",
    }))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .map(({ time, type, title, detail }) => ({ time, type, title, detail }));
  return entries;
}

export async function getPlatformTimeline(clusterId?: string): Promise<mock.TimelineEvent[]> {
  try {
    const events = await apiFetch<RawResourceEvent[]>("/events", { limit: 12, cluster_id: clusterId });
    return events.map((event) => ({
      time: relativeTime(event.timestamp),
      label: `${event.event_type} ${event.resource_kind}`,
      detail: event.resource_namespace ? `${event.resource_name} · ${event.resource_namespace}` : event.resource_name,
      tone: event.event_type === "DELETED" ? "warning" : "neutral",
    }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Pods / Nodes / Namespaces / Workloads — derived from real cluster_events,
// no backend endpoint needed beyond /events (see getLatestResourceState).
// ---------------------------------------------------------------------------

export async function getPods(clusterId?: string): Promise<mock.MockPod[]> {
  const [podEvents, metrics] = await Promise.all([
    getLatestResourceState("Pod", clusterId),
    getPodMetrics(100, clusterId),
  ]);
  const metricsByKey = new Map(metrics.map((m) => [`${m.namespace}/${m.pod}`, m]));
  return podEvents.map((event) => {
    const obj = event.raw_object ?? {};
    const status = obj.status ?? {};
    const spec = obj.spec ?? {};
    const containerStatuses: any[] = status.containerStatuses ?? [];
    const restarts = containerStatuses.reduce((sum, cs) => sum + (cs.restartCount ?? 0), 0);
    const key = `${event.resource_namespace ?? ""}/${event.resource_name}`;
    const metric = metricsByKey.get(key);
    return {
      name: event.resource_name,
      namespace: event.resource_namespace ?? "default",
      node: spec.nodeName ?? "—",
      status: (status.phase ?? "Unknown") as mock.PodPhase,
      restarts,
      cpu: metric ? `${Math.round(metric.cpu_cores * 1000)}m` : "—",
      memory: metric ? `${Math.round(metric.memory_bytes / (1024 * 1024))}Mi` : "—",
      age: ageFrom(obj.metadata?.creationTimestamp),
    };
  });
}

export async function getNodes(clusterId?: string): Promise<mock.MockNode[]> {
  const [nodeEvents, metrics, podEvents, podMetrics] = await Promise.all([
    getLatestResourceState("Node", clusterId),
    getNodeMetrics(clusterId),
    getLatestResourceState("Pod", clusterId),
    getPodMetrics(100, clusterId),
  ]);
  const metricsByName = new Map(metrics.map((m) => [m.name, m]));
  const podMetricsByKey = new Map(podMetrics.map((m) => [`${m.namespace}/${m.pod}`, m]));

  return nodeEvents.map((event) => {
    const obj = event.raw_object ?? {};
    const status = obj.status ?? {};
    const metadata = obj.metadata ?? {};
    const labels: Record<string, string> = metadata.labels ?? {};
    const conditions: mock.NodeCondition[] = (status.conditions ?? []).map((c: any) => ({
      type: c.type,
      status: c.status,
      message: c.message ?? "",
    }));
    const readyCondition = conditions.find((c) => c.type === "Ready");
    const podsOnNode = podEvents.filter((p) => (p.raw_object?.spec ?? {}).nodeName === event.resource_name);
    const topPods = podsOnNode
      .map((p) => {
        const key = `${p.resource_namespace ?? ""}/${p.resource_name}`;
        const m = podMetricsByKey.get(key);
        return {
          name: p.resource_name,
          cpuCores: m?.cpu_cores ?? 0,
          cpu: m ? `${Math.round(m.cpu_cores * 1000)}m` : "—",
          memory: m ? `${Math.round(m.memory_bytes / (1024 * 1024))}Mi` : "—",
        };
      })
      .sort((a, b) => b.cpuCores - a.cpuCores)
      .slice(0, 2)
      .map(({ name, cpu, memory }) => ({ name, cpu, memory }));
    const metric = metricsByName.get(event.resource_name);

    return {
      name: event.resource_name,
      role: labels["node-role.kubernetes.io/control-plane"] !== undefined ? "control-plane" : "worker",
      status: readyCondition?.status === "True" ? "Ready" : "NotReady",
      cpuPercent: metric?.cpu_percent != null ? Math.round(metric.cpu_percent) : 0,
      memoryPercent: metric?.memory_percent != null ? Math.round(metric.memory_percent) : 0,
      diskPercent: metric?.disk_percent != null ? Math.round(metric.disk_percent) : 0,
      pods: podsOnNode.length,
      podCapacity: Number(status.capacity?.pods ?? 0),
      age: ageFrom(metadata.creationTimestamp),
      version: status.nodeInfo?.kubeletVersion ?? "—",
      conditions,
      topPods,
    };
  });
}

export async function getNamespaces(clusterId?: string): Promise<mock.MockNamespace[]> {
  const [nsEvents, podEvents] = await Promise.all([
    getLatestResourceState("Namespace", clusterId),
    getLatestResourceState("Pod", clusterId),
  ]);
  return nsEvents.map((event) => {
    const obj = event.raw_object ?? {};
    const podCount = podEvents.filter((p) => p.resource_namespace === event.resource_name).length;
    return {
      name: event.resource_name,
      status: (obj.status?.phase ?? "Active") as mock.MockNamespace["status"],
      pods: podCount,
      age: ageFrom(obj.metadata?.creationTimestamp),
    };
  });
}

export async function getDeployments(clusterId?: string): Promise<mock.MockDeployment[]> {
  const deployEvents = await getLatestResourceState("Deployment", clusterId);
  return deployEvents.map((event) => {
    const obj = event.raw_object ?? {};
    const status = obj.status ?? {};
    const spec = obj.spec ?? {};
    const desired = spec.replicas ?? status.replicas ?? 0;
    const ready = status.readyReplicas ?? 0;
    return {
      name: event.resource_name,
      namespace: event.resource_namespace ?? "default",
      status: ready === desired && desired > 0 ? "Healthy" : "Degraded",
      replicas: `${ready}/${desired}`,
      age: ageFrom(obj.metadata?.creationTimestamp),
    };
  });
}

export async function getDaemonSets(clusterId?: string) {
  const dsEvents = await getLatestResourceState("DaemonSet", clusterId);
  return dsEvents.map((event) => {
    const obj = event.raw_object ?? {};
    const status = obj.status ?? {};
    return {
      name: event.resource_name,
      namespace: event.resource_namespace ?? "default",
      desired: status.desiredNumberScheduled ?? 0,
      ready: status.numberReady ?? 0,
      age: ageFrom(obj.metadata?.creationTimestamp),
    };
  });
}

export interface ServicePort {
  port: number;
  targetPort: string;
  protocol: string;
  nodePort?: number;
}

export interface ServiceSummary {
  name: string;
  namespace: string;
  type: string;
  clusterIP: string;
  ports: ServicePort[];
  matchingPods: number;
  age: string;
}

// The Watcher doesn't track Endpoints/EndpointSlices, so "matching pods" is
// computed here by matching each Service's spec.selector against the real
// Pod labels already derived by getPods() — same honesty rule as
// everywhere else: no selector (e.g. ExternalName services) means we can't
// know, so it's reported as 0 rather than guessed.
export async function getServices(clusterId?: string): Promise<ServiceSummary[]> {
  const [serviceEvents, podEvents] = await Promise.all([
    getLatestResourceState("Service", clusterId),
    getLatestResourceState("Pod", clusterId),
  ]);

  return serviceEvents.map((event) => {
    const obj = event.raw_object ?? {};
    const spec = obj.spec ?? {};
    const selector: Record<string, string> = spec.selector ?? {};
    const selectorEntries = Object.entries(selector);
    const matchingPods = selectorEntries.length
      ? podEvents.filter((pod) => {
          if (pod.resource_namespace !== event.resource_namespace) return false;
          const labels: Record<string, string> = pod.raw_object?.metadata?.labels ?? {};
          return selectorEntries.every(([key, value]) => labels[key] === value);
        }).length
      : 0;

    return {
      name: event.resource_name,
      namespace: event.resource_namespace ?? "default",
      type: spec.type ?? "ClusterIP",
      clusterIP: spec.clusterIP ?? "—",
      ports: (spec.ports ?? []).map((p: any) => ({
        port: p.port,
        targetPort: String(p.targetPort ?? p.port),
        protocol: p.protocol ?? "TCP",
        nodePort: p.nodePort,
      })),
      matchingPods,
      age: ageFrom(obj.metadata?.creationTimestamp),
    };
  });
}

// ---------------------------------------------------------------------------
// No backend yet — Log Analysis / SLO Tracker / Learning & Memory /
// Remediation agents are all Phase 1+ per CLAUDE.md. Honest empties.
// ---------------------------------------------------------------------------

export async function getLogs(): Promise<mock.LogEntry[]> {
  return [];
}

export async function getSlo(): Promise<typeof mock.SLO | null> {
  return null;
}

export async function getPostmortems(): Promise<mock.Postmortem[]> {
  return [];
}

export async function getAiActions(): Promise<mock.AiAction[]> {
  return [];
}

export { mock };
