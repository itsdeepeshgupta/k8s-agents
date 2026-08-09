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
from typing import Any, Optional

import asyncpg
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from schemas.events import ClusterEvent, Incident, Finding

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://sre:devpassword@localhost:5432/k8s_sre"
)
CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",")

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


class ClusterHealth(BaseModel):
    total_nodes: int
    ready_nodes: int
    total_pods: int
    running_pods: int
    failed_pods: int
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
ORDER BY detected_at DESC
LIMIT $2 OFFSET $3
"""

GET_INCIDENT_SQL = "SELECT * FROM incidents WHERE id = $1"

GET_FINDINGS_SQL = "SELECT * FROM findings WHERE incident_id = $1 ORDER BY created_at ASC"

LIST_EVENTS_SQL = """
SELECT * FROM cluster_events
WHERE ($1::text IS NULL OR resource_kind = $1)
  AND ($2::text IS NULL OR resource_namespace = $2)
ORDER BY timestamp DESC
LIMIT $3
"""

CLUSTER_HEALTH_LATEST_SQL = """
SELECT DISTINCT ON (resource_kind, resource_name, resource_namespace)
    resource_kind, resource_name, resource_namespace, event_type, resource_status
FROM cluster_events
WHERE resource_kind IN ('Node', 'Pod')
ORDER BY resource_kind, resource_name, resource_namespace, timestamp DESC, id DESC
"""

CLUSTER_HEALTH_SEVERITY_SQL = """
SELECT severity, count(*) AS count FROM incidents
WHERE status != 'resolved'
GROUP BY severity
"""

SEVERITY_WEIGHTS = {"critical": 20, "warning": 10, "info": 3}


def _compute_cluster_health(
    latest_rows: list[asyncpg.Record], severity_rows: list[asyncpg.Record]
) -> ClusterHealth:
    total_nodes = ready_nodes = total_pods = running_pods = failed_pods = 0

    for row in latest_rows:
        if row["event_type"] == "DELETED":
            continue
        status = json.loads(row["resource_status"]) if row["resource_status"] else {}

        if row["resource_kind"] == "Node":
            total_nodes += 1
            conditions = status.get("conditions") or []
            ready_cond = next((c for c in conditions if c.get("type") == "Ready"), None)
            if ready_cond and ready_cond.get("status") == "True":
                ready_nodes += 1
        elif row["resource_kind"] == "Pod":
            total_pods += 1
            phase = status.get("phase")
            if phase == "Running":
                running_pods += 1
            elif phase == "Failed":
                failed_pods += 1

    open_incidents_count = {row["severity"]: row["count"] for row in severity_rows}

    health_score = 100
    for severity, weight in SEVERITY_WEIGHTS.items():
        health_score -= weight * open_incidents_count.get(severity, 0)
    health_score = max(0, min(100, health_score))

    return ClusterHealth(
        total_nodes=total_nodes,
        ready_nodes=ready_nodes,
        total_pods=total_pods,
        running_pods=running_pods,
        failed_pods=failed_pods,
        open_incidents_count=open_incidents_count,
        health_score=health_score,
    )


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
    logger.info("api_gateway_starting", extra={"extra_fields": {"cors_origins": CORS_ORIGINS}})
    try:
        yield
    finally:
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


@app.get("/api/v1/incidents", response_model=list[Incident])
async def list_incidents(
    request: Request,
    status: Optional[str] = Query(None, pattern="^(open|investigating|resolved)$"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> list[Incident]:
    pool: asyncpg.Pool = request.app.state.pool
    rows = await pool.fetch(LIST_INCIDENTS_SQL, status, limit, offset)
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


@app.get("/api/v1/events", response_model=list[ClusterEvent])
async def list_events(
    request: Request,
    resource_kind: Optional[str] = None,
    namespace: Optional[str] = None,
    limit: int = Query(50, ge=1, le=1000),
) -> list[ClusterEvent]:
    pool: asyncpg.Pool = request.app.state.pool
    rows = await pool.fetch(LIST_EVENTS_SQL, resource_kind, namespace, limit)
    return [_row_to_cluster_event(r) for r in rows]


@app.get("/api/v1/cluster/health", response_model=ClusterHealth)
async def cluster_health(request: Request) -> ClusterHealth:
    pool: asyncpg.Pool = request.app.state.pool
    latest_rows = await pool.fetch(CLUSTER_HEALTH_LATEST_SQL)
    severity_rows = await pool.fetch(CLUSTER_HEALTH_SEVERITY_SQL)
    return _compute_cluster_health(latest_rows, severity_rows)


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
