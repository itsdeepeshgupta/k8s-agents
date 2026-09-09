"""API Gateway — FastAPI app serving the dashboard's REST + WebSocket API.

Real-time push design: rather than poll, GET /ws/events relies on Postgres
LISTEN/NOTIFY (see the notify_cluster_event/notify_incident triggers in
db/schema.sql — CLAUDE.md calls this out explicitly as the intended
mechanism before reaching for Redis). A single dedicated asyncpg connection
(LISTEN needs a persistent connection, not one borrowed from the pool)
receives NOTIFYs from any writer — the Watcher, the Incident Detection
Agent, anything — and rebroadcasts them to every connected WebSocket client.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, Literal, Optional

import asyncpg
import httpx
from fastapi import FastAPI, HTTPException, Path, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from schemas.events import ClusterEvent, Incident, Finding

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://sre:devpassword@localhost:5432/k8s_sre"
)
CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",")

# The API Gateway runs as a host process, not inside the cluster, same as
# every other service here — reaching Prometheus needs the same kind of
# port-forward already used to browse it directly (see monitoring/README.md):
#   kubectl port-forward -n monitoring svc/prometheus 9090:9090
PROMETHEUS_URL = os.environ.get("PROMETHEUS_URL", "http://localhost:9090")

# Kubernetes object names are DNS-1123 subdomains — this is defense in depth
# against a name (used to build a PromQL query string) containing anything
# that could break out of the query, not because a real cluster could ever
# produce one that doesn't match.
K8S_NAME_PATTERN = r"^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$"

logger = logging.getLogger("api_gateway")


# --------------------------------------------------------------------------
# Structured JSON logging (same small formatter as the watcher/detection
# agent — no shared "common" module exists yet to put this in once).
# --------------------------------------------------------------------------


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        extra_fields = getattr(record, "extra_fields", None)
        if extra_fields:
            payload.update(extra_fields)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(os.environ.get("LOG_LEVEL", level))


configure_logging()


# --------------------------------------------------------------------------
# Response models not already covered by schemas/events.py — those three
# mirror DB tables 1:1; these are API-layer aggregates/compositions.
# --------------------------------------------------------------------------


class IncidentDetail(Incident):
    findings: list[Finding] = Field(default_factory=list)


class IncidentStatusUpdate(BaseModel):
    status: Literal["open", "investigating", "resolved"]


class NodeHealth(BaseModel):
    name: str
    ready: bool


class ClusterSummary(BaseModel):
    cluster_id: str
    event_count: int
    last_seen: Optional[datetime]


class ClusterHealth(BaseModel):
    total_nodes: int
    ready_nodes: int
    nodes: list[NodeHealth]
    total_pods: int
    running_pods: int
    pending_pods: int
    failed_pods: int
    # A pod can have phase == "Running" while crash-looping — Kubernetes'
    # phase only tracks "has a container ever started", not "is it healthy".
    # This counts Running pods with at least one not-ready container, so the
    # dashboard doesn't call a crash-looping pod "healthy" just because
    # phase-wise it technically is.
    unhealthy_pods: int
    total_deployments: int
    healthy_deployments: int
    degraded_deployments: int
    total_namespaces: int
    namespaces: list[str]
    open_incidents_count: dict[str, int]
    health_score: int


# --------------------------------------------------------------------------
# Row -> Pydantic helpers (asyncpg hands back JSONB columns as raw text)
# --------------------------------------------------------------------------


def _row_to_incident(row: asyncpg.Record) -> Incident:
    data = dict(row)
    data["evidence"] = json.loads(data["evidence"]) if data["evidence"] else []
    return Incident(**data)


def _row_to_finding(row: asyncpg.Record) -> Finding:
    data = dict(row)
    data["detail"] = json.loads(data["detail"]) if data["detail"] else None
    return Finding(**data)


def _row_to_cluster_event(row: asyncpg.Record) -> ClusterEvent:
    data = dict(row)
    data["resource_status"] = json.loads(data["resource_status"]) if data["resource_status"] else None
    data["raw_object"] = json.loads(data["raw_object"])
    return ClusterEvent(**data)


# --------------------------------------------------------------------------
# SQL — module-level constants so tests can match on them exactly, same
# pattern as services/agents/incident_detection.py.
# --------------------------------------------------------------------------

LIST_INCIDENTS_SQL = """
SELECT * FROM incidents
WHERE ($1::text IS NULL OR status = $1)
  AND ($4::text IS NULL OR cluster_id = $4)
ORDER BY detected_at DESC
LIMIT $2 OFFSET $3
"""

GET_INCIDENT_SQL = "SELECT * FROM incidents WHERE id = $1"

# Real multi-cluster support: each Watcher instance is started with its own
# CLUSTER_ID (see services/watcher/watcher.py's module docstring) and tags
# every row it writes — this just reports which cluster_ids actually have
# data, so the dashboard's environment selector reflects real connected
# clusters instead of a hardcoded fake dev/uat/prod list.
GET_CLUSTERS_SQL = """
SELECT cluster_id, count(*) AS event_count, max(timestamp) AS last_seen
FROM cluster_events
GROUP BY cluster_id
ORDER BY cluster_id
"""

GET_FINDINGS_SQL = "SELECT * FROM findings WHERE incident_id = $1 ORDER BY created_at ASC"

# Manually setting status is bookkeeping in our own database, not a cluster
# mutation (CLAUDE.md's read-only rule is about the K8s API, not this).
# Resolving sets resolved_at; reopening clears it. If the underlying rule
# still finds the condition true on its next poll, it just creates a fresh
# incident (see services/agents/incident_detection.py's dedup key) — manual
# and automatic resolution don't conflict.
UPDATE_INCIDENT_STATUS_SQL = """
UPDATE incidents
SET status = $2, resolved_at = CASE WHEN $2 = 'resolved' THEN now() ELSE NULL END
WHERE id = $1
RETURNING *
"""

LIST_EVENTS_SQL = """
SELECT * FROM cluster_events
WHERE ($1::text IS NULL OR resource_kind = $1)
  AND ($2::text IS NULL OR resource_namespace = $2)
  AND ($4::text IS NULL OR cluster_id = $4)
ORDER BY timestamp DESC
LIMIT $3
"""

CLUSTER_HEALTH_LATEST_SQL = """
SELECT DISTINCT ON (resource_kind, resource_name, resource_namespace)
    resource_kind, resource_name, resource_namespace, event_type, resource_status
FROM cluster_events
WHERE resource_kind IN ('Node', 'Pod', 'Deployment')
  AND ($1::text IS NULL OR cluster_id = $1)
ORDER BY resource_kind, resource_name, resource_namespace, timestamp DESC, id DESC
"""

CLUSTER_HEALTH_SEVERITY_SQL = """
SELECT severity, count(*) AS count FROM incidents
WHERE status != 'resolved'
  AND ($1::text IS NULL OR cluster_id = $1)
GROUP BY severity
"""

SEVERITY_WEIGHTS = {"critical": 20, "warning": 10, "info": 3}


def _deployment_is_healthy(status: dict[str, Any]) -> bool:
    # Deployment .status carries both the current total replica count and
    # how many are ready — no need to reach into .spec for the desired
    # count. status.replicas is absent while the Deployment is being
    # created from zero, hence the None check (not "degraded", just new).
    replicas = status.get("replicas")
    ready_replicas = status.get("readyReplicas") or 0
    conditions = status.get("conditions") or []
    progressing = next((c for c in conditions if c.get("type") == "Progressing"), None)
    if progressing is not None and progressing.get("status") == "False":
        return False
    if replicas is not None and ready_replicas != replicas:
        return False
    return True


def _compute_cluster_health(
    latest_rows: list[asyncpg.Record], severity_rows: list[asyncpg.Record]
) -> ClusterHealth:
    total_nodes = ready_nodes = 0
    total_pods = running_pods = pending_pods = failed_pods = unhealthy_pods = 0
    total_deployments = healthy_deployments = degraded_deployments = 0
    nodes: list[NodeHealth] = []
    namespaces: set[str] = set()

    for row in latest_rows:
        if row["event_type"] == "DELETED":
            continue
        status = json.loads(row["resource_status"]) if row["resource_status"] else {}

        if row["resource_namespace"]:
            namespaces.add(row["resource_namespace"])

        if row["resource_kind"] == "Node":
            total_nodes += 1
            conditions = status.get("conditions") or []
            ready_cond = next((c for c in conditions if c.get("type") == "Ready"), None)
            is_ready = bool(ready_cond and ready_cond.get("status") == "True")
            if is_ready:
                ready_nodes += 1
            nodes.append(NodeHealth(name=row["resource_name"], ready=is_ready))
        elif row["resource_kind"] == "Pod":
            total_pods += 1
            phase = status.get("phase")
            if phase == "Running":
                running_pods += 1
                container_statuses = status.get("containerStatuses") or []
                if any(cs.get("ready") is False for cs in container_statuses):
                    unhealthy_pods += 1
            elif phase == "Pending":
                pending_pods += 1
            elif phase == "Failed":
                failed_pods += 1
        elif row["resource_kind"] == "Deployment":
            total_deployments += 1
            if _deployment_is_healthy(status):
                healthy_deployments += 1
            else:
                degraded_deployments += 1

    nodes.sort(key=lambda n: n.name)

    open_incidents_count = {row["severity"]: row["count"] for row in severity_rows}

    health_score = 100
    for severity, weight in SEVERITY_WEIGHTS.items():
        health_score -= weight * open_incidents_count.get(severity, 0)
    health_score = max(0, min(100, health_score))

    return ClusterHealth(
        total_nodes=total_nodes,
        ready_nodes=ready_nodes,
        nodes=nodes,
        total_pods=total_pods,
        running_pods=running_pods,
        pending_pods=pending_pods,
        failed_pods=failed_pods,
        unhealthy_pods=unhealthy_pods,
        total_deployments=total_deployments,
        healthy_deployments=healthy_deployments,
        degraded_deployments=degraded_deployments,
        total_namespaces=len(namespaces),
        namespaces=sorted(namespaces),
        open_incidents_count=open_incidents_count,
        health_score=health_score,
    )


# --------------------------------------------------------------------------
# Metrics — proxied from Prometheus (already deployed in monitoring/), not
# stored anywhere ourselves. Node metrics come from node-exporter; pod
# metrics come from cAdvisor via the kubelet, both already scraped by the
# "node-exporter"/"kubernetes-cadvisor" jobs in
# monitoring/manifests/prometheus.yaml.
# --------------------------------------------------------------------------


class MetricPoint(BaseModel):
    timestamp: float
    value: float


class NodeMetrics(BaseModel):
    name: str
    cpu_percent: Optional[float]
    memory_percent: Optional[float]
    disk_percent: Optional[float]


class NodeMetricsHistory(BaseModel):
    cpu: list[MetricPoint]
    memory: list[MetricPoint]
    disk: list[MetricPoint]


class PodMetrics(BaseModel):
    namespace: str
    pod: str
    cpu_cores: float
    memory_bytes: float


def _resolve_prometheus_url(cluster_id: Optional[str]) -> str:
    # Multi-cluster: each real cluster has its own Prometheus (its own
    # port-forward or in-cluster address). PROMETHEUS_URL_<CLUSTER_ID> (e.g.
    # PROMETHEUS_URL_PROD) overrides the default for that cluster; with only
    # one cluster configured this just falls through to PROMETHEUS_URL
    # unchanged.
    if cluster_id:
        override = os.environ.get(f"PROMETHEUS_URL_{cluster_id.upper()}")
        if override:
            return override
    return PROMETHEUS_URL


async def _prom_instant_query(
    client: httpx.AsyncClient, query: str, cluster_id: Optional[str] = None
) -> list[dict[str, Any]]:
    prometheus_url = _resolve_prometheus_url(cluster_id)
    try:
        resp = await client.get(f"{prometheus_url}/api/v1/query", params={"query": query})
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail=(
                f"Could not reach Prometheus at {prometheus_url} — is "
                "`kubectl port-forward -n monitoring svc/prometheus 9090:9090` running?"
            ),
        ) from exc
    data = resp.json()
    if data.get("status") != "success":
        raise HTTPException(status_code=502, detail=f"Prometheus query failed: {data}")
    return data["data"]["result"]


async def _prom_range_query(
    client: httpx.AsyncClient,
    query: str,
    minutes: int,
    step_seconds: int,
    cluster_id: Optional[str] = None,
) -> list[dict[str, Any]]:
    prometheus_url = _resolve_prometheus_url(cluster_id)
    now = datetime.now(timezone.utc).timestamp()
    try:
        resp = await client.get(
            f"{prometheus_url}/api/v1/query_range",
            params={
                "query": query,
                "start": now - minutes * 60,
                "end": now,
                "step": step_seconds,
            },
        )
        resp.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail=(
                f"Could not reach Prometheus at {prometheus_url} — is "
                "`kubectl port-forward -n monitoring svc/prometheus 9090:9090` running?"
            ),
        ) from exc
    data = resp.json()
    if data.get("status") != "success":
        raise HTTPException(status_code=502, detail=f"Prometheus query failed: {data}")
    return data["data"]["result"]


def _single_value(result: list[dict[str, Any]], label: str, label_value: str) -> Optional[float]:
    for series in result:
        if series["metric"].get(label) == label_value:
            return float(series["value"][1])
    return None


def _scalar_value(result: list[dict[str, Any]]) -> Optional[float]:
    """For a query with no grouping label — exactly one series, if any."""
    if not result:
        return None
    return float(result[0]["value"][1])


# --------------------------------------------------------------------------
# WebSocket broadcast
# --------------------------------------------------------------------------


async def _broadcast(app: FastAPI, message: dict[str, Any]) -> None:
    text = json.dumps(message, default=str)
    stale: list[WebSocket] = []
    for ws in list(app.state.ws_clients):
        try:
            await ws.send_text(text)
        except Exception:
            stale.append(ws)
    for ws in stale:
        app.state.ws_clients.discard(ws)


def _make_notify_handler(app: FastAPI, message_type: str):
    # A plain (non-async) callback, not a coroutine function: asyncpg's
    # add_listener supports both, but a plain callback + manual
    # create_task works across a wider range of asyncpg versions.
    def _handler(connection: Any, pid: int, channel: str, payload: str) -> None:
        try:
            data = json.loads(payload)
        except json.JSONDecodeError:
            logger.exception("notify_payload_decode_error", extra={"extra_fields": {"channel": channel}})
            return
        asyncio.create_task(_broadcast(app, {"type": message_type, "data": data}))

    return _handler


# --------------------------------------------------------------------------
# App setup
# --------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.pool = await asyncpg.create_pool(dsn=DATABASE_URL, min_size=1, max_size=10)
    app.state.ws_clients = set()
    app.state.listen_conn = await asyncpg.connect(dsn=DATABASE_URL)
    await app.state.listen_conn.add_listener(
        "cluster_events_channel", _make_notify_handler(app, "event")
    )
    await app.state.listen_conn.add_listener(
        "incidents_channel", _make_notify_handler(app, "incident")
    )
    app.state.http_client = httpx.AsyncClient(timeout=10.0)
    logger.info(
        "api_gateway_starting",
        extra={"extra_fields": {"cors_origins": CORS_ORIGINS, "prometheus_url": PROMETHEUS_URL}},
    )
    try:
        yield
    finally:
        await app.state.http_client.aclose()
        await app.state.listen_conn.close()
        await app.state.pool.close()
        logger.info("api_gateway_stopped")


app = FastAPI(title="K8s AI SRE API Gateway", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def log_requests(request: Request, call_next):
    start = time.monotonic()
    response = await call_next(request)
    duration_ms = round((time.monotonic() - start) * 1000, 2)
    logger.info(
        "http_request",
        extra={
            "extra_fields": {
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            }
        },
    )
    return response


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "version": "0.1.0"}


@app.get("/api/v1/clusters", response_model=list[ClusterSummary])
async def list_clusters(request: Request) -> list[ClusterSummary]:
    pool: asyncpg.Pool = request.app.state.pool
    rows = await pool.fetch(GET_CLUSTERS_SQL)
    return [
        ClusterSummary(cluster_id=r["cluster_id"], event_count=r["event_count"], last_seen=r["last_seen"])
        for r in rows
    ]


@app.get("/api/v1/incidents", response_model=list[Incident])
async def list_incidents(
    request: Request,
    status: Optional[str] = Query(None, pattern="^(open|investigating|resolved)$"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    cluster_id: Optional[str] = None,
) -> list[Incident]:
    pool: asyncpg.Pool = request.app.state.pool
    rows = await pool.fetch(LIST_INCIDENTS_SQL, status, limit, offset, cluster_id)
    return [_row_to_incident(r) for r in rows]


@app.get("/api/v1/incidents/{incident_id}", response_model=IncidentDetail)
async def get_incident(incident_id: uuid.UUID, request: Request) -> IncidentDetail:
    pool: asyncpg.Pool = request.app.state.pool
    row = await pool.fetchrow(GET_INCIDENT_SQL, incident_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    incident = _row_to_incident(row)
    finding_rows = await pool.fetch(GET_FINDINGS_SQL, incident_id)
    findings = [_row_to_finding(r) for r in finding_rows]
    return IncidentDetail(**incident.model_dump(), findings=findings)


@app.patch("/api/v1/incidents/{incident_id}", response_model=Incident)
async def update_incident_status(
    incident_id: uuid.UUID, body: IncidentStatusUpdate, request: Request
) -> Incident:
    pool: asyncpg.Pool = request.app.state.pool
    row = await pool.fetchrow(UPDATE_INCIDENT_STATUS_SQL, incident_id, body.status)
    if row is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    logger.info(
        "incident_status_updated",
        extra={"extra_fields": {"incident_id": str(incident_id), "status": body.status}},
    )
    return _row_to_incident(row)


@app.get("/api/v1/events", response_model=list[ClusterEvent])
async def list_events(
    request: Request,
    resource_kind: Optional[str] = None,
    namespace: Optional[str] = None,
    limit: int = Query(50, ge=1, le=1000),
    cluster_id: Optional[str] = None,
) -> list[ClusterEvent]:
    pool: asyncpg.Pool = request.app.state.pool
    rows = await pool.fetch(LIST_EVENTS_SQL, resource_kind, namespace, limit, cluster_id)
    return [_row_to_cluster_event(r) for r in rows]


@app.get("/api/v1/cluster/health", response_model=ClusterHealth)
async def cluster_health(request: Request, cluster_id: Optional[str] = None) -> ClusterHealth:
    pool: asyncpg.Pool = request.app.state.pool
    latest_rows = await pool.fetch(CLUSTER_HEALTH_LATEST_SQL, cluster_id)
    severity_rows = await pool.fetch(CLUSTER_HEALTH_SEVERITY_SQL, cluster_id)
    return _compute_cluster_health(latest_rows, severity_rows)


@app.get("/api/v1/metrics/nodes", response_model=list[NodeMetrics])
async def node_metrics(request: Request, cluster_id: Optional[str] = None) -> list[NodeMetrics]:
    client: httpx.AsyncClient = request.app.state.http_client
    cpu_result, mem_result, disk_result = await asyncio.gather(
        _prom_instant_query(
            client,
            '100 * (1 - avg by (node) '
            '(rate(node_cpu_seconds_total{job="node-exporter", mode="idle"}[5m])))',
            cluster_id,
        ),
        _prom_instant_query(
            client,
            '100 * (1 - (node_memory_MemAvailable_bytes{job="node-exporter"} '
            '/ node_memory_MemTotal_bytes{job="node-exporter"}))',
            cluster_id,
        ),
        _prom_instant_query(
            client,
            '100 * (1 - (node_filesystem_avail_bytes'
            '{job="node-exporter", mountpoint="/", fstype!="tmpfs"} '
            '/ node_filesystem_size_bytes{job="node-exporter", mountpoint="/", fstype!="tmpfs"}))',
            cluster_id,
        ),
    )

    node_names = {
        series["metric"].get("node")
        for series in (*cpu_result, *mem_result, *disk_result)
        if series["metric"].get("node")
    }

    return [
        NodeMetrics(
            name=name,
            cpu_percent=_single_value(cpu_result, "node", name),
            memory_percent=_single_value(mem_result, "node", name),
            disk_percent=_single_value(disk_result, "node", name),
        )
        for name in sorted(node_names)
    ]


@app.get("/api/v1/metrics/nodes/{name}/history", response_model=NodeMetricsHistory)
async def node_metrics_history(
    request: Request,
    name: str = Path(..., pattern=K8S_NAME_PATTERN),
    minutes: int = Query(60, ge=5, le=1440),
    cluster_id: Optional[str] = None,
) -> NodeMetricsHistory:
    client: httpx.AsyncClient = request.app.state.http_client
    # Aim for ~240 points regardless of the requested range.
    step_seconds = max(15, (minutes * 60) // 240)

    cpu_query = (
        "100 * (1 - avg(rate(node_cpu_seconds_total"
        f'{{job="node-exporter", mode="idle", node="{name}"}}[5m])))'
    )
    mem_query = (
        f'100 * (1 - (node_memory_MemAvailable_bytes{{job="node-exporter", node="{name}"}} '
        f'/ node_memory_MemTotal_bytes{{job="node-exporter", node="{name}"}}))'
    )
    disk_query = (
        "100 * (1 - (node_filesystem_avail_bytes"
        f'{{job="node-exporter", node="{name}", mountpoint="/", fstype!="tmpfs"}} '
        "/ node_filesystem_size_bytes"
        f'{{job="node-exporter", node="{name}", mountpoint="/", fstype!="tmpfs"}}))'
    )

    cpu_result, mem_result, disk_result = await asyncio.gather(
        _prom_range_query(client, cpu_query, minutes, step_seconds, cluster_id),
        _prom_range_query(client, mem_query, minutes, step_seconds, cluster_id),
        _prom_range_query(client, disk_query, minutes, step_seconds, cluster_id),
    )

    def _to_points(result: list[dict[str, Any]]) -> list[MetricPoint]:
        if not result:
            return []
        return [MetricPoint(timestamp=ts, value=float(val)) for ts, val in result[0]["values"]]

    return NodeMetricsHistory(
        cpu=_to_points(cpu_result),
        memory=_to_points(mem_result),
        disk=_to_points(disk_result),
    )


@app.get("/api/v1/metrics/pods", response_model=list[PodMetrics])
async def pod_metrics(
    request: Request, limit: int = Query(10, ge=1, le=100), cluster_id: Optional[str] = None
) -> list[PodMetrics]:
    client: httpx.AsyncClient = request.app.state.http_client
    cpu_result, mem_result = await asyncio.gather(
        _prom_instant_query(
            client,
            "sum by (namespace, pod) (rate(container_cpu_usage_seconds_total"
            '{container!="", container!="POD"}[5m]))',
            cluster_id,
        ),
        _prom_instant_query(
            client,
            "sum by (namespace, pod) (container_memory_working_set_bytes"
            '{container!="", container!="POD"})',
            cluster_id,
        ),
    )

    memory_by_key = {
        (series["metric"].get("namespace", ""), series["metric"].get("pod", "")): float(
            series["value"][1]
        )
        for series in mem_result
    }

    combined = [
        PodMetrics(
            namespace=series["metric"].get("namespace", ""),
            pod=series["metric"].get("pod", ""),
            cpu_cores=float(series["value"][1]),
            memory_bytes=memory_by_key.get(
                (series["metric"].get("namespace", ""), series["metric"].get("pod", "")), 0.0
            ),
        )
        for series in cpu_result
    ]
    combined.sort(key=lambda p: p.cpu_cores, reverse=True)
    return combined[:limit]


class ClusterResourceMetrics(BaseModel):
    cpu_percent: Optional[float]
    memory_percent: Optional[float]
    network_mbps: Optional[float]
    storage_percent: Optional[float]


@app.get("/api/v1/metrics/cluster", response_model=ClusterResourceMetrics)
async def cluster_metrics(request: Request, cluster_id: Optional[str] = None) -> ClusterResourceMetrics:
    """Cluster-wide (not per-node) resource usage — feeds the dashboard's
    Resource Health tiles with real numbers instead of a fixed demo scenario."""
    client: httpx.AsyncClient = request.app.state.http_client
    cpu_result, mem_result, net_result, disk_result = await asyncio.gather(
        _prom_instant_query(
            client,
            '100 * (1 - avg(rate(node_cpu_seconds_total{job="node-exporter", mode="idle"}[5m])))',
            cluster_id,
        ),
        _prom_instant_query(
            client,
            "100 * (1 - (sum(node_memory_MemAvailable_bytes{job=\"node-exporter\"}) "
            '/ sum(node_memory_MemTotal_bytes{job="node-exporter"})))',
            cluster_id,
        ),
        _prom_instant_query(
            client,
            "sum(rate(node_network_receive_bytes_total{job=\"node-exporter\", device!=\"lo\"}[5m]) "
            '+ rate(node_network_transmit_bytes_total{job="node-exporter", device!="lo"}[5m])) '
            "* 8 / 1000000",
            cluster_id,
        ),
        _prom_instant_query(
            client,
            "100 * (1 - (sum(node_filesystem_avail_bytes"
            '{job="node-exporter", mountpoint="/", fstype!="tmpfs"}) '
            "/ sum(node_filesystem_size_bytes"
            '{job="node-exporter", mountpoint="/", fstype!="tmpfs"})))',
            cluster_id,
        ),
    )
    return ClusterResourceMetrics(
        cpu_percent=_scalar_value(cpu_result),
        memory_percent=_scalar_value(mem_result),
        network_mbps=_scalar_value(net_result),
        storage_percent=_scalar_value(disk_result),
    )


class ClusterResourceMetricsHistory(BaseModel):
    cpu: list[MetricPoint]
    memory: list[MetricPoint]
    network: list[MetricPoint]
    storage: list[MetricPoint]


@app.get("/api/v1/metrics/cluster/history", response_model=ClusterResourceMetricsHistory)
async def cluster_metrics_history(
    request: Request,
    minutes: int = Query(60, ge=5, le=10080),
    cluster_id: Optional[str] = None,
) -> ClusterResourceMetricsHistory:
    """Cluster-wide sparkline series for the Overview page's Resource Health
    tiles — same aggregate queries as /metrics/cluster, ranged instead of
    instant."""
    client: httpx.AsyncClient = request.app.state.http_client
    step_seconds = max(15, (minutes * 60) // 60)

    cpu_query = '100 * (1 - avg(rate(node_cpu_seconds_total{job="node-exporter", mode="idle"}[5m])))'
    mem_query = (
        "100 * (1 - (sum(node_memory_MemAvailable_bytes{job=\"node-exporter\"}) "
        '/ sum(node_memory_MemTotal_bytes{job="node-exporter"})))'
    )
    net_query = (
        "sum(rate(node_network_receive_bytes_total{job=\"node-exporter\", device!=\"lo\"}[5m]) "
        '+ rate(node_network_transmit_bytes_total{job="node-exporter", device!="lo"}[5m])) '
        "* 8 / 1000000"
    )
    disk_query = (
        "100 * (1 - (sum(node_filesystem_avail_bytes"
        '{job="node-exporter", mountpoint="/", fstype!="tmpfs"}) '
        "/ sum(node_filesystem_size_bytes"
        '{job="node-exporter", mountpoint="/", fstype!="tmpfs"})))'
    )

    cpu_result, mem_result, net_result, disk_result = await asyncio.gather(
        _prom_range_query(client, cpu_query, minutes, step_seconds, cluster_id),
        _prom_range_query(client, mem_query, minutes, step_seconds, cluster_id),
        _prom_range_query(client, net_query, minutes, step_seconds, cluster_id),
        _prom_range_query(client, disk_query, minutes, step_seconds, cluster_id),
    )

    def _to_points(result: list[dict[str, Any]]) -> list[MetricPoint]:
        if not result:
            return []
        return [MetricPoint(timestamp=ts, value=float(val)) for ts, val in result[0]["values"]]

    return ClusterResourceMetricsHistory(
        cpu=_to_points(cpu_result),
        memory=_to_points(mem_result),
        network=_to_points(net_result),
        storage=_to_points(disk_result),
    )


@app.websocket("/ws/events")
async def ws_events(websocket: WebSocket) -> None:
    await websocket.accept()
    websocket.app.state.ws_clients.add(websocket)
    logger.info("ws_client_connected", extra={"extra_fields": {"clients": len(websocket.app.state.ws_clients)}})
    try:
        while True:
            # Push-only channel — we don't expect client messages, but need
            # to await something to detect the disconnect.
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        websocket.app.state.ws_clients.discard(websocket)
        logger.info(
            "ws_client_disconnected",
            extra={"extra_fields": {"clients": len(websocket.app.state.ws_clients)}},
        )
