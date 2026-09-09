/**
 * Centralized mock data for KubeAssist — every page reads from here so
 * numbers never contradict each other across pages (per CLAUDE.md's
 * Dashboard design direction). This is deliberately the ONLY place these
 * values are hardcoded; pages should import from here, never inline a
 * number that also appears elsewhere.
 *
 * api.ts falls back to this data when the real API Gateway (Phase 0
 * Tasks 0.1-0.6, already built) isn't reachable, so the UI is fully
 * demonstrable standalone and switches to live data transparently once the
 * backend is up.
 */

export type Severity = "critical" | "warning" | "info";
export type IncidentStatus = "open" | "investigating" | "resolved";

// ---------------------------------------------------------------------------
// Cluster identity + top-level counts
// ---------------------------------------------------------------------------

export const CLUSTER = {
  name: "production",
  environment: "production",
};

export const COUNTS = {
  nodes: { total: 3, healthy: 3 },
  pods: { total: 24, running: 22, pending: 1, failed: 1 },
  deployments: { total: 6, healthy: 5, degraded: 1 },
  namespaces: { total: 4, active: 4, terminating: 0 },
  alerts: { total: 3, critical: 1, warning: 2 },
  incidents: { active: 3 },
};

function sparkline(base: number, variance: number, points = 12): number[] {
  // Deterministic (no Math.random by design — see AGENT notes on
  // reproducibility) gentle wave so every render/page shows the same shape.
  return Array.from({ length: points }, (_, i) =>
    Math.round(base + variance * Math.sin(i / 1.8) + (i % 3) * (variance / 4))
  );
}

export const KPI_SPARKLINES = {
  nodes: sparkline(3, 0.4),
  pods: sparkline(23, 2),
  deployments: sparkline(5.5, 0.8),
  namespaces: sparkline(4, 0.2),
  alerts: sparkline(2, 1.5),
};

// ---------------------------------------------------------------------------
// Cluster health
// ---------------------------------------------------------------------------

export interface HealthCheck {
  label: string;
  ok: boolean;
}

export const CLUSTER_HEALTH = {
  score: 92,
  status: "Healthy" as const,
  checks: [
    { label: "Nodes healthy", ok: true },
    { label: "API Server healthy", ok: true },
    { label: "Networking healthy", ok: true },
    { label: "1 degraded deployment", ok: false },
    { label: "2 unhealthy pods", ok: false },
  ] satisfies HealthCheck[],
  scoreExplanation:
    "Score starts at 100 and subtracts weighted penalties per open incident " +
    "(critical -20, warning -10, info -3) and per degraded resource. Currently: " +
    "1 critical incident (-20), 2 warning incidents (-20) less minor recovery " +
    "credit → 92/100.",
};

// ---------------------------------------------------------------------------
// Resource health (CPU / Memory / Network / Storage)
// ---------------------------------------------------------------------------

export interface ResourceMetric {
  label: string;
  percent: number;
  current: string;
  capacity: string;
  avg: string;
  series: number[];
}

export const RESOURCE_HEALTH: Record<"cpu" | "memory" | "network" | "storage", ResourceMetric> = {
  cpu: {
    label: "CPU Usage",
    percent: 42,
    current: "1.26 cores",
    capacity: "3.00 cores",
    avg: "41%",
    series: sparkline(42, 8),
  },
  memory: {
    label: "Memory Usage",
    percent: 67,
    current: "10.7 GiB",
    capacity: "16 GiB",
    avg: "65%",
    series: sparkline(67, 6),
  },
  network: {
    label: "Network I/O",
    percent: 31,
    current: "312 Mbps",
    capacity: "1 Gbps",
    avg: "29%",
    series: sparkline(31, 10),
  },
  storage: {
    label: "Storage Usage",
    percent: 54,
    current: "276 GiB",
    capacity: "500 GiB",
    avg: "52%",
    series: sparkline(54, 4),
  },
};

// ---------------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------------

export interface TimelineEntry {
  time: string;
  label: string;
  detail?: string;
}

export interface EvidenceItem {
  label: string;
  confirmed: boolean;
}

export interface Incident {
  id: string;
  title: string;
  businessTitle: string;
  technicalDetail: string;
  severity: Severity;
  status: IncidentStatus;
  aiConfidence: number;
  startedAt: string;
  startedAgo: string;
  duration: string;
  environment: string;
  rootCause: string;
  trigger: string;
  impact: "High" | "Medium" | "Low";
  affectedRequestsPerMin: number;
  errorRatePercent: number;
  estRecoveryMinutes: number;
  affectedServices: string[];
  onCall: string;
  timeline: TimelineEntry[];
  evidence: EvidenceItem[];
  alternativeCauses: { cause: string; likelihood: number }[];
  recommendedAction: {
    title: string;
    description: string;
    risk: "Low" | "Medium" | "High";
  };
  logs: { timestamp: string; severity: Severity; message: string; source: string }[];
  affectedResources: { kind: string; name: string; namespace: string }[];
  relatedAlerts: string[];
  changeHistory: string[];
}

export const INCIDENTS: Incident[] = [
  {
    id: "INC-1024",
    title: "Payment API Unavailable",
    businessTitle: "Customers may be unable to complete payments",
    technicalDetail: "payment-api pods crash-looping after v2.3.2 deployment",
    severity: "critical",
    status: "investigating",
    aiConfidence: 92,
    startedAt: "10:28 AM",
    startedAgo: "13m ago",
    duration: "13m",
    environment: "production",
    rootCause: "Database connection pool exhausted",
    trigger: "payment-api v2.3.2 deployed 18m ago",
    impact: "High",
    affectedRequestsPerMin: 1240,
    errorRatePercent: 18,
    estRecoveryMinutes: 12,
    affectedServices: ["payment-api", "checkout", "order-service"],
    onCall: "SRE Team",
    timeline: [
      { time: "10:10 AM", label: "payment-api v2.3.2 deployed" },
      { time: "10:24 AM", label: "Error rate began climbing" },
      { time: "10:28 AM", label: "Incident opened", detail: "Automatically detected by rule-based engine" },
      { time: "10:31 AM", label: "AI investigation started" },
      { time: "10:35 AM", label: "Root cause identified", detail: "Database connection pool exhausted" },
    ],
    evidence: [
      { label: "Connection pool metrics show 100% utilization since 10:24 AM", confirmed: true },
      { label: "Deployment v2.3.2 changed pool size from 50 to 20", confirmed: true },
      { label: "Error logs show 'connection timeout' spike correlating with deploy", confirmed: true },
      { label: "No corresponding database-side resource exhaustion", confirmed: true },
    ],
    alternativeCauses: [
      { cause: "Downstream database outage", likelihood: 8 },
      { cause: "Network partition to database", likelihood: 5 },
    ],
    recommendedAction: {
      title: "Roll back payment-api to v2.3.1",
      description:
        "Revert the deployment to restore the previous connection pool size (50). This is the fastest safe mitigation while a proper fix is prepared.",
      risk: "Low",
    },
    logs: [
      { timestamp: "10:24:12", severity: "warning", message: "connection pool utilization at 92%", source: "payment-api" },
      { timestamp: "10:24:45", severity: "critical", message: "connection timeout after 5000ms", source: "payment-api" },
      { timestamp: "10:25:01", severity: "critical", message: "failed to acquire DB connection: pool exhausted", source: "payment-api" },
      { timestamp: "10:26:30", severity: "warning", message: "retrying request, attempt 3/3", source: "checkout" },
    ],
    affectedResources: [
      { kind: "Deployment", name: "payment-api", namespace: "payments" },
      { kind: "Service", name: "payment-api", namespace: "payments" },
      { kind: "Pod", name: "payment-api-7d9f8c-x2n4k", namespace: "payments" },
    ],
    relatedAlerts: ["HighErrorRate:payment-api", "DBConnectionPoolExhausted"],
    changeHistory: ["Deployment payment-api v2.3.1 → v2.3.2 at 10:10 AM"],
  },
  {
    id: "INC-1025",
    title: "High Memory Usage on Node ip-10-0-2-15",
    businessTitle: "One node is under memory pressure; no customer impact yet",
    technicalDetail: "Node memory usage at 87% and climbing",
    severity: "warning",
    status: "investigating",
    aiConfidence: 78,
    startedAt: "10:20 AM",
    startedAgo: "21m ago",
    duration: "21m",
    environment: "production",
    rootCause: "Memory leak suspected in analytics-worker pods scheduled on this node",
    trigger: "Gradual memory growth over 6 hours",
    impact: "Medium",
    affectedRequestsPerMin: 0,
    errorRatePercent: 0,
    estRecoveryMinutes: 25,
    affectedServices: ["analytics-worker"],
    onCall: "SRE Team",
    timeline: [
      { time: "04:00 AM", label: "Memory usage begins climbing steadily" },
      { time: "10:20 AM", label: "Incident opened", detail: "Threshold crossed: 85% node memory" },
      { time: "10:22 AM", label: "AI investigation started" },
    ],
    evidence: [
      { label: "Memory usage grew linearly over 6 hours with no plateau", confirmed: true },
      { label: "analytics-worker pods on this node show matching growth pattern", confirmed: true },
      { label: "No corresponding traffic increase to explain growth", confirmed: true },
    ],
    alternativeCauses: [{ cause: "Legitimate increased workload", likelihood: 15 }],
    recommendedAction: {
      title: "Restart analytics-worker pods on affected node",
      description: "Rolling restart will free leaked memory immediately while the leak itself is patched.",
      risk: "Low",
    },
    logs: [
      { timestamp: "10:15:00", severity: "warning", message: "node memory usage at 85%", source: "kubelet" },
      { timestamp: "10:20:00", severity: "warning", message: "node memory usage at 87%", source: "kubelet" },
    ],
    affectedResources: [{ kind: "Node", name: "ip-10-0-2-15", namespace: "" }],
    relatedAlerts: ["NodeMemoryPressure"],
    changeHistory: [],
  },
  {
    id: "INC-1026",
    title: "Image Pull Errors in analytics-worker",
    businessTitle: "New analytics-worker pods are failing to start",
    technicalDetail: "ImagePullBackOff for analytics-worker:2.1.4",
    severity: "warning",
    status: "open",
    aiConfidence: 75,
    startedAt: "10:23 AM",
    startedAgo: "18m ago",
    duration: "18m",
    environment: "production",
    rootCause: "Image tag 2.1.4 was never pushed to the registry",
    trigger: "Deployment scaled up, scheduling new pods",
    impact: "Low",
    affectedRequestsPerMin: 0,
    errorRatePercent: 0,
    estRecoveryMinutes: 8,
    affectedServices: ["analytics-worker"],
    onCall: "SRE Team",
    timeline: [
      { time: "10:23 AM", label: "Deployment scaled 3 → 5 replicas" },
      { time: "10:23 AM", label: "Incident opened", detail: "ImagePullBackOff detected" },
    ],
    evidence: [
      { label: "Registry returns 404 for analytics-worker:2.1.4", confirmed: true },
      { label: "Last successfully pushed tag is 2.1.3", confirmed: true },
    ],
    alternativeCauses: [{ cause: "Registry authentication failure", likelihood: 10 }],
    recommendedAction: {
      title: "Roll back to analytics-worker:2.1.3",
      description: "The last known-good image tag exists in the registry and can be redeployed immediately.",
      risk: "Low",
    },
    logs: [
      { timestamp: "10:23:10", severity: "warning", message: "Failed to pull image \"analytics-worker:2.1.4\": not found", source: "kubelet" },
    ],
    affectedResources: [{ kind: "Deployment", name: "analytics-worker", namespace: "analytics" }],
    relatedAlerts: ["ImagePullBackOff:analytics-worker"],
    changeHistory: ["Deployment analytics-worker scaled 3 → 5 at 10:23 AM"],
  },
];

// ---------------------------------------------------------------------------
// AI Investigation Progress
// ---------------------------------------------------------------------------

export type StepStatus = "done" | "in_progress" | "pending";

export interface InvestigationStep {
  label: string;
  status: StepStatus;
}

export interface Investigation {
  id: string;
  incidentId: string;
  title: string;
  steps: InvestigationStep[];
  overallProgress: number;
}

export const INVESTIGATIONS: Investigation[] = [
  {
    id: "INV-501",
    incidentId: "INC-1024",
    title: "Payment API Unavailable",
    steps: [
      { label: "Collecting Logs", status: "done" },
      { label: "Analyzing Events", status: "done" },
      { label: "Analyzing Metrics", status: "done" },
      { label: "Correlating Changes", status: "done" },
      { label: "Analyzing Dependencies", status: "in_progress" },
      { label: "Root Cause Identification", status: "pending" },
      { label: "Recommendation", status: "pending" },
    ],
    overallProgress: 71,
  },
  {
    id: "INV-502",
    incidentId: "INC-1025",
    title: "High Memory Usage on Node ip-10-0-2-15",
    steps: [
      { label: "Collecting Logs", status: "done" },
      { label: "Analyzing Events", status: "done" },
      { label: "Analyzing Metrics", status: "in_progress" },
      { label: "Correlating Changes", status: "pending" },
      { label: "Root Cause Identification", status: "pending" },
    ],
    overallProgress: 40,
  },
];

// ---------------------------------------------------------------------------
// Business Impact (Overview, col 3)
// ---------------------------------------------------------------------------

export const BUSINESS_IMPACT = {
  incidentId: "INC-1024",
  impact: "HIGH IMPACT" as const,
  summary: "Payment service is currently unavailable. Customers may be unable to complete payments.",
  affectedRequestsPerMin: 1240,
  errorRatePercent: 18,
  estRecoveryMinutes: 12,
  affectedServices: ["payment-api", "checkout", "order-service"],
  started: "10:28 AM",
  status: "Investigating" as const,
  onCall: "SRE Team",
};

// ---------------------------------------------------------------------------
// What Changed?
// ---------------------------------------------------------------------------

export type ChangeType = "deployment" | "configmap" | "image" | "argocd";

export interface ChangeEntry {
  time: string;
  type: ChangeType;
  title: string;
  detail: string;
  linkedIncidentId?: string;
}

export const CHANGES: ChangeEntry[] = [
  {
    time: "10:15 AM",
    type: "deployment",
    title: "Deployment",
    detail: "payment-api v2.3.1 → v2.3.2",
    linkedIncidentId: "INC-1024",
  },
  {
    time: "10:12 AM",
    type: "configmap",
    title: "ConfigMap",
    detail: "payment-config updated",
    linkedIncidentId: "INC-1024",
  },
  {
    time: "10:10 AM",
    type: "image",
    title: "Image",
    detail: "payment-api:2.3.2 deployed",
    linkedIncidentId: "INC-1024",
  },
  {
    time: "10:05 AM",
    type: "argocd",
    title: "ArgoCD Sync",
    detail: "production sync completed",
  },
  {
    time: "09:50 AM",
    type: "deployment",
    title: "Deployment",
    detail: "analytics-worker scaled 3 → 5",
    linkedIncidentId: "INC-1026",
  },
  {
    time: "09:30 AM",
    type: "configmap",
    title: "ConfigMap",
    detail: "logging-config updated",
  },
];

export const CHANGE_AI_CORRELATION_PERCENT = 92;

// ---------------------------------------------------------------------------
// Platform Timeline (Overview, row 4)
// ---------------------------------------------------------------------------

export interface TimelineEvent {
  time: string;
  label: string;
  detail: string;
  tone: "neutral" | "warning" | "danger";
}

export const PLATFORM_TIMELINE: TimelineEvent[] = [
  { time: "09:45 AM", label: "ArgoCD Sync", detail: "production sync completed", tone: "neutral" },
  { time: "10:00 AM", label: "ConfigMap Updated", detail: "payment-config updated", tone: "neutral" },
  { time: "10:10 AM", label: "Image Deployed", detail: "payment-api:2.3.2 deployed", tone: "neutral" },
  { time: "10:15 AM", label: "Deployment", detail: "payment-api v2.3.2", tone: "neutral" },
  { time: "10:20 AM", label: "Error Rate ↑", detail: "Payment API error rate 18%", tone: "warning" },
  { time: "10:23 AM", label: "Memory Usage ↑", detail: "Node ip-10-0-2-15 87% used", tone: "warning" },
  { time: "10:28 AM", label: "Pod Restarts", detail: "payment-api pods restarted", tone: "danger" },
  { time: "10:28 AM", label: "Incident Created", detail: "Payment API Unavailable", tone: "danger" },
  { time: "10:30 AM", label: "AI Investigation", detail: "Root cause in progress", tone: "neutral" },
];

// ---------------------------------------------------------------------------
// AI Actions
// ---------------------------------------------------------------------------

export type ActionLifecycleStage =
  | "suggested"
  | "awaiting_approval"
  | "approved"
  | "executing"
  | "verifying"
  | "completed";

export const ACTION_LIFECYCLE_STAGES: { key: ActionLifecycleStage; label: string }[] = [
  { key: "suggested", label: "Suggested" },
  { key: "awaiting_approval", label: "Awaiting Approval" },
  { key: "approved", label: "Approved" },
  { key: "executing", label: "Executing" },
  { key: "verifying", label: "Verifying" },
  { key: "completed", label: "Completed" },
];

export interface AiAction {
  id: string;
  incidentId?: string;
  problem: string;
  recommendation: string;
  currentValue: string;
  recommendedValue: string;
  risk: "Low" | "Medium" | "High";
  impact: string;
  rollback: string;
  stage: ActionLifecycleStage;
}

export const AI_ACTIONS: AiAction[] = [
  {
    id: "ACT-2001",
    incidentId: "INC-1024",
    problem: "payment-api connection pool exhausted after v2.3.2 deploy",
    recommendation: "Roll back payment-api to v2.3.1",
    currentValue: "v2.3.2 (pool size 20)",
    recommendedValue: "v2.3.1 (pool size 50)",
    risk: "Low",
    impact: "Restores payment-api availability within ~2 minutes",
    rollback: "Re-deploy v2.3.2 if issue persists",
    stage: "awaiting_approval",
  },
  {
    id: "ACT-2002",
    incidentId: "INC-1025",
    problem: "analytics-worker pods on ip-10-0-2-15 leaking memory",
    recommendation: "Rolling restart analytics-worker pods on affected node",
    currentValue: "3 pods running since 04:00 AM",
    recommendedValue: "3 pods restarted",
    risk: "Low",
    impact: "Frees ~4 GiB of leaked memory on the node",
    rollback: "None needed — restart is non-destructive",
    stage: "suggested",
  },
];

// ---------------------------------------------------------------------------
// Pods
// ---------------------------------------------------------------------------

export type PodPhase = "Running" | "Pending" | "Failed" | "Succeeded" | "Unknown";

export interface MockPod {
  name: string;
  namespace: string;
  node: string;
  status: PodPhase;
  restarts: number;
  cpu: string;
  memory: string;
  age: string;
}

const NODE_NAMES = ["ip-10-0-1-23", "ip-10-0-2-15", "ip-10-0-3-08"];

function buildPods(): MockPod[] {
  const running: MockPod[] = [
    { name: "payment-api-7d9f8c-x2n4k", namespace: "payments", node: NODE_NAMES[0], status: "Running", restarts: 3, cpu: "180m", memory: "320Mi", age: "13m" },
    { name: "payment-api-7d9f8c-p8j2m", namespace: "payments", node: NODE_NAMES[1], status: "Running", restarts: 2, cpu: "165m", memory: "298Mi", age: "13m" },
    { name: "checkout-6c8b9d-f4k1n", namespace: "payments", node: NODE_NAMES[0], status: "Running", restarts: 0, cpu: "90m", memory: "210Mi", age: "2d" },
    { name: "order-service-5f7d8c-q9w2e", namespace: "orders", node: NODE_NAMES[2], status: "Running", restarts: 0, cpu: "120m", memory: "256Mi", age: "5d" },
    { name: "analytics-worker-8b6c7d-a1s2d", namespace: "analytics", node: NODE_NAMES[1], status: "Running", restarts: 1, cpu: "310m", memory: "890Mi", age: "6h" },
    { name: "analytics-worker-8b6c7d-z3x4c", namespace: "analytics", node: NODE_NAMES[1], status: "Running", restarts: 1, cpu: "295m", memory: "870Mi", age: "6h" },
    { name: "coredns-668d6bf9bc-c5vhl", namespace: "kube-system", node: NODE_NAMES[0], status: "Running", restarts: 1, cpu: "10m", memory: "45Mi", age: "12d" },
    { name: "coredns-668d6bf9bc-qhhjg", namespace: "kube-system", node: NODE_NAMES[1], status: "Running", restarts: 1, cpu: "9m", memory: "42Mi", age: "12d" },
    { name: "ingress-nginx-controller-7f9c6d", namespace: "ingress-nginx", node: NODE_NAMES[2], status: "Running", restarts: 0, cpu: "45m", memory: "128Mi", age: "12d" },
    { name: "prometheus-server-9f8b7c-m1n2b", namespace: "monitoring", node: NODE_NAMES[0], status: "Running", restarts: 0, cpu: "220m", memory: "612Mi", age: "12d" },
    { name: "grafana-6d8c9b-k3l4m", namespace: "monitoring", node: NODE_NAMES[1], status: "Running", restarts: 0, cpu: "60m", memory: "180Mi", age: "12d" },
    { name: "loki-0", namespace: "monitoring", node: NODE_NAMES[2], status: "Running", restarts: 0, cpu: "80m", memory: "340Mi", age: "12d" },
    { name: "fluent-bit-x849h", namespace: "monitoring", node: NODE_NAMES[0], status: "Running", restarts: 0, cpu: "15m", memory: "60Mi", age: "12d" },
    { name: "fluent-bit-p6f8d", namespace: "monitoring", node: NODE_NAMES[1], status: "Running", restarts: 0, cpu: "14m", memory: "58Mi", age: "12d" },
    { name: "fluent-bit-z2q9r", namespace: "monitoring", node: NODE_NAMES[2], status: "Running", restarts: 0, cpu: "16m", memory: "61Mi", age: "12d" },
    { name: "user-service-4d6f8b-h5g6f", namespace: "identity", node: NODE_NAMES[2], status: "Running", restarts: 0, cpu: "70m", memory: "190Mi", age: "9d" },
    { name: "user-service-4d6f8b-j7k8l", namespace: "identity", node: NODE_NAMES[0], status: "Running", restarts: 0, cpu: "68m", memory: "185Mi", age: "9d" },
    { name: "notification-svc-3c5e7a-d9f1g", namespace: "identity", node: NODE_NAMES[1], status: "Running", restarts: 0, cpu: "40m", memory: "120Mi", age: "9d" },
    { name: "gateway-2b4d6c-r3t4y", namespace: "default", node: NODE_NAMES[2], status: "Running", restarts: 0, cpu: "150m", memory: "300Mi", age: "12d" },
    { name: "gateway-2b4d6c-u5i6o", namespace: "default", node: NODE_NAMES[0], status: "Running", restarts: 0, cpu: "148m", memory: "295Mi", age: "12d" },
    { name: "redis-cache-0", namespace: "default", node: NODE_NAMES[1], status: "Running", restarts: 0, cpu: "55m", memory: "512Mi", age: "12d" },
    { name: "kube-proxy-jm85r", namespace: "kube-system", node: NODE_NAMES[2], status: "Running", restarts: 1, cpu: "8m", memory: "32Mi", age: "12d" },
  ];
  const pending: MockPod[] = [
    { name: "analytics-worker-8b6c7d-new1x", namespace: "analytics", node: "—", status: "Pending", restarts: 0, cpu: "—", memory: "—", age: "18m" },
  ];
  const failed: MockPod[] = [
    { name: "analytics-worker-8b6c7d-fail9y", namespace: "analytics", node: NODE_NAMES[1], status: "Failed", restarts: 5, cpu: "0m", memory: "0Mi", age: "18m" },
  ];
  return [...running, ...pending, ...failed];
}

export const PODS: MockPod[] = buildPods();

// ---------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------

export interface NodeCondition {
  type: string;
  status: "True" | "False";
  message: string;
}

export interface MockNode {
  name: string;
  role: "control-plane" | "worker";
  status: "Ready" | "NotReady";
  cpuPercent: number;
  memoryPercent: number;
  diskPercent: number;
  pods: number;
  podCapacity: number;
  age: string;
  version: string;
  conditions: NodeCondition[];
  topPods: { name: string; cpu: string; memory: string }[];
}

export const NODES: MockNode[] = [
  {
    name: NODE_NAMES[0],
    role: "control-plane",
    status: "Ready",
    cpuPercent: 38,
    memoryPercent: 54,
    diskPercent: 41,
    pods: 9,
    podCapacity: 110,
    age: "12d",
    version: "v1.32.2",
    conditions: [
      { type: "Ready", status: "True", message: "kubelet is posting ready status" },
      { type: "MemoryPressure", status: "False", message: "kubelet has sufficient memory available" },
      { type: "DiskPressure", status: "False", message: "kubelet has no disk pressure" },
      { type: "PIDPressure", status: "False", message: "kubelet has sufficient PID available" },
    ],
    topPods: [
      { name: "prometheus-server-9f8b7c-m1n2b", cpu: "220m", memory: "612Mi" },
      { name: "payment-api-7d9f8c-x2n4k", cpu: "180m", memory: "320Mi" },
    ],
  },
  {
    name: NODE_NAMES[1],
    role: "worker",
    status: "Ready",
    cpuPercent: 61,
    memoryPercent: 87,
    diskPercent: 48,
    pods: 8,
    podCapacity: 110,
    age: "12d",
    version: "v1.32.2",
    conditions: [
      { type: "Ready", status: "True", message: "kubelet is posting ready status" },
      { type: "MemoryPressure", status: "False", message: "kubelet has sufficient memory available" },
      { type: "DiskPressure", status: "False", message: "kubelet has no disk pressure" },
      { type: "PIDPressure", status: "False", message: "kubelet has sufficient PID available" },
    ],
    topPods: [
      { name: "analytics-worker-8b6c7d-a1s2d", cpu: "310m", memory: "890Mi" },
      { name: "analytics-worker-8b6c7d-z3x4c", cpu: "295m", memory: "870Mi" },
    ],
  },
  {
    name: NODE_NAMES[2],
    role: "worker",
    status: "Ready",
    cpuPercent: 29,
    memoryPercent: 46,
    diskPercent: 55,
    pods: 7,
    podCapacity: 110,
    age: "12d",
    version: "v1.32.2",
    conditions: [
      { type: "Ready", status: "True", message: "kubelet is posting ready status" },
      { type: "MemoryPressure", status: "False", message: "kubelet has sufficient memory available" },
      { type: "DiskPressure", status: "False", message: "kubelet has no disk pressure" },
      { type: "PIDPressure", status: "False", message: "kubelet has sufficient PID available" },
    ],
    topPods: [
      { name: "order-service-5f7d8c-q9w2e", cpu: "120m", memory: "256Mi" },
      { name: "gateway-2b4d6c-r3t4y", cpu: "150m", memory: "300Mi" },
    ],
  },
];

// ---------------------------------------------------------------------------
// Namespaces
// ---------------------------------------------------------------------------

export interface MockNamespace {
  name: string;
  status: "Active" | "Terminating";
  pods: number;
  age: string;
}

export const NAMESPACES: MockNamespace[] = [
  { name: "payments", status: "Active", pods: 3, age: "60d" },
  { name: "analytics", status: "Active", pods: 4, age: "45d" },
  { name: "orders", status: "Active", pods: 1, age: "60d" },
  { name: "default", status: "Active", pods: 3, age: "90d" },
];

// ---------------------------------------------------------------------------
// Workloads
// ---------------------------------------------------------------------------

export interface MockDeployment {
  name: string;
  namespace: string;
  status: "Healthy" | "Degraded";
  replicas: string;
  age: string;
}

export const DEPLOYMENTS: MockDeployment[] = [
  { name: "payment-api", namespace: "payments", status: "Degraded", replicas: "2/2", age: "60d" },
  { name: "checkout", namespace: "payments", status: "Healthy", replicas: "2/2", age: "60d" },
  { name: "order-service", namespace: "orders", status: "Healthy", replicas: "1/1", age: "60d" },
  { name: "analytics-worker", namespace: "analytics", status: "Healthy", replicas: "2/2", age: "45d" },
  { name: "user-service", namespace: "identity", status: "Healthy", replicas: "2/2", age: "90d" },
  { name: "gateway", namespace: "default", status: "Healthy", replicas: "2/2", age: "90d" },
];

export const DAEMONSETS: { name: string; namespace: string; desired: number; ready: number; age: string }[] = [
  { name: "fluent-bit", namespace: "monitoring", desired: 3, ready: 3, age: "12d" },
  { name: "kube-proxy", namespace: "kube-system", desired: 3, ready: 3, age: "90d" },
];

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

export interface LogEntry {
  timestamp: string;
  severity: Severity;
  message: string;
  source: string;
  namespace: string;
  pod: string;
  container: string;
}

export const LOGS: LogEntry[] = [
  { timestamp: "10:35:02", severity: "info", message: "AI investigation identified root cause: connection pool exhausted", source: "kubeassist-agent", namespace: "payments", pod: "payment-api-7d9f8c-x2n4k", container: "payment-api" },
  { timestamp: "10:26:30", severity: "warning", message: "retrying request, attempt 3/3", source: "checkout", namespace: "payments", pod: "checkout-6c8b9d-f4k1n", container: "checkout" },
  { timestamp: "10:25:01", severity: "critical", message: "failed to acquire DB connection: pool exhausted", source: "payment-api", namespace: "payments", pod: "payment-api-7d9f8c-x2n4k", container: "payment-api" },
  { timestamp: "10:24:45", severity: "critical", message: "connection timeout after 5000ms", source: "payment-api", namespace: "payments", pod: "payment-api-7d9f8c-p8j2m", container: "payment-api" },
  { timestamp: "10:24:12", severity: "warning", message: "connection pool utilization at 92%", source: "payment-api", namespace: "payments", pod: "payment-api-7d9f8c-x2n4k", container: "payment-api" },
  { timestamp: "10:23:10", severity: "warning", message: "Failed to pull image \"analytics-worker:2.1.4\": not found", source: "kubelet", namespace: "analytics", pod: "analytics-worker-8b6c7d-new1x", container: "analytics-worker" },
  { timestamp: "10:20:00", severity: "warning", message: "node memory usage at 87%", source: "kubelet", namespace: "", pod: "", container: "" },
  { timestamp: "10:15:03", severity: "info", message: "deployment payment-api rolled out: v2.3.2", source: "deployment-controller", namespace: "payments", pod: "", container: "" },
  { timestamp: "09:50:11", severity: "info", message: "scaled analytics-worker 3 → 5 replicas", source: "deployment-controller", namespace: "analytics", pod: "", container: "" },
  { timestamp: "09:30:00", severity: "info", message: "configmap logging-config updated", source: "kube-apiserver", namespace: "monitoring", pod: "", container: "" },
];

// ---------------------------------------------------------------------------
// SLO / SLA
// ---------------------------------------------------------------------------

export const SLO = {
  availability: { current: 99.92, target: 99.9 },
  errorRatePercent: 0.34,
  p99LatencyMs: 420,
  errorBudgetRemainingPercent: 62,
  burnRate: 1.4,
  mttdMinutes: 3,
  mttrMinutes: 24,
  incidentCount30d: 7,
};

// ---------------------------------------------------------------------------
// Postmortems
// ---------------------------------------------------------------------------

export interface Postmortem {
  id: string;
  incidentId: string;
  title: string;
  date: string;
  durationMinutes: number;
  mttdMinutes: number;
  mttrMinutes: number;
  timeToResolveMinutes: number;
  summary: string;
  rootCause: string;
  recommendations: string[];
}

export const POSTMORTEMS: Postmortem[] = [
  {
    id: "PM-301",
    incidentId: "INC-1024",
    title: "Payment API Unavailable — Postmortem",
    date: "Today",
    durationMinutes: 34,
    mttdMinutes: 2,
    mttrMinutes: 18,
    timeToResolveMinutes: 34,
    summary:
      "A deployment reduced the payment-api database connection pool size from 50 to 20, causing pool " +
      "exhaustion under normal production load and a spike in payment failures.",
    rootCause: "Connection pool size regression introduced in v2.3.2, undetected by pre-deploy checks.",
    recommendations: [
      "Add a pre-deploy check that diffs connection pool / resource configuration against the previous release",
      "Add an alert on connection pool utilization ≥ 80%",
      "Require load testing for any change touching database client configuration",
    ],
  },
];
