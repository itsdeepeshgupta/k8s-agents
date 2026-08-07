"""Incident Detection Agent — rule-based, NO LLM (see CLAUDE.md).

Polls cluster_events for rows inserted since the last check, runs every
registered @detection_rule against each event, and reconciles the result
into the incidents table: create one if a bad condition newly applies and
none is already open for that resource+type, or resolve the open one if a
rule explicitly reports the condition has cleared.

Rule contract — each rule is `(event, state) -> Optional[DetectionResult]`:
  - return None            → this rule doesn't apply to this event, or there
                             isn't yet enough information to decide either
                             way. The runner does nothing: no create, no
                             resolve. (Used for "just started, might clear on
                             its own before the threshold" cases.)
  - DetectionResult(matched=True, ...)  → condition present; ensure an open
                             incident exists.
  - DetectionResult(matched=False, ...) → rule evaluated this resource and
                             confirmed the condition is NOT present; resolve
                             any open incident of that type for it.

`state` is a plain dict, private per rule, persisted across polls — for
rules that need to track "how long has this been going on" themselves
(there's no Kubernetes field that says "since when has replicas mismatched",
unlike Pending, which can just use the pod's own creationTimestamp).
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Optional

import asyncpg

from schemas.events import ClusterEvent

logger = logging.getLogger("incident_detection")

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://sre:devpassword@localhost:5432/k8s_sre"
)
POLL_INTERVAL_SECONDS = float(os.environ.get("POLL_INTERVAL_SECONDS", "2"))

PENDING_THRESHOLD_SECONDS = 60
REPLICA_MISMATCH_THRESHOLD_SECONDS = 60


# --------------------------------------------------------------------------
# Structured JSON logging (duplicated from services/watcher/watcher.py —
# small enough that a shared "common" module isn't worth the coupling yet).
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


# --------------------------------------------------------------------------
# Rule registry
# --------------------------------------------------------------------------


@dataclass
class DetectionResult:
    matched: bool
    incident_type: str
    severity: str
    resource_kind: str
    resource_name: str
    resource_namespace: Optional[str]
    title: str
    evidence: dict[str, Any] = field(default_factory=dict)


RuleFunc = Callable[[ClusterEvent, dict[str, Any]], Optional[DetectionResult]]

_RULES: list[RuleFunc] = []
_RULE_STATE: dict[str, dict[str, Any]] = {}


def detection_rule(func: RuleFunc) -> RuleFunc:
    _RULES.append(func)
    _RULE_STATE[func.__name__] = {}
    return func


def _get_in(d: Optional[dict[str, Any]], *keys: str) -> Any:
    cur: Any = d
    for k in keys:
        if not isinstance(cur, dict):
            return None
        cur = cur.get(k)
    return cur


def _resource_desc(kind: str, name: str, namespace: Optional[str]) -> str:
    return f"{kind} {name} in namespace {namespace}" if namespace else f"{kind} {name}"


def _age_seconds(iso_timestamp: Optional[str], now: datetime) -> Optional[float]:
    if not iso_timestamp:
        return None
    try:
        created = datetime.fromisoformat(iso_timestamp.replace("Z", "+00:00"))
    except ValueError:
        return None
    return (now - created).total_seconds()


# --------------------------------------------------------------------------
# Detection rules
# --------------------------------------------------------------------------


@detection_rule
def crash_loop_backoff(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    if event.resource_kind != "Pod":
        return None
    name, ns = event.resource_name, event.resource_namespace
    for cs in _get_in(event.raw_object, "status", "containerStatuses") or []:
        waiting = _get_in(cs, "state", "waiting") or {}
        if waiting.get("reason") == "CrashLoopBackOff":
            return DetectionResult(
                matched=True,
                incident_type="CrashLoopBackOff",
                severity="critical",
                resource_kind="Pod",
                resource_name=name,
                resource_namespace=ns,
                title=f"{_resource_desc('Pod', name, ns)} is in CrashLoopBackOff",
                evidence={"container": cs.get("name"), "message": waiting.get("message")},
            )
    return DetectionResult(
        matched=False,
        incident_type="CrashLoopBackOff",
        severity="critical",
        resource_kind="Pod",
        resource_name=name,
        resource_namespace=ns,
        title="",
        evidence={},
    )


@detection_rule
def image_pull_backoff(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    if event.resource_kind != "Pod":
        return None
    name, ns = event.resource_name, event.resource_namespace
    for cs in _get_in(event.raw_object, "status", "containerStatuses") or []:
        waiting = _get_in(cs, "state", "waiting") or {}
        reason = waiting.get("reason")
        if reason in ("ImagePullBackOff", "ErrImagePull"):
            return DetectionResult(
                matched=True,
                incident_type="ImagePullBackOff",
                severity="critical",
                resource_kind="Pod",
                resource_name=name,
                resource_namespace=ns,
                title=f"{_resource_desc('Pod', name, ns)} is in ImagePullBackOff",
                evidence={
                    "container": cs.get("name"),
                    "waiting_reason": reason,
                    "message": waiting.get("message"),
                },
            )
    return DetectionResult(
        matched=False,
        incident_type="ImagePullBackOff",
        severity="critical",
        resource_kind="Pod",
        resource_name=name,
        resource_namespace=ns,
        title="",
        evidence={},
    )


@detection_rule
def oom_killed(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    if event.resource_kind != "Pod":
        return None
    name, ns = event.resource_name, event.resource_namespace
    for cs in _get_in(event.raw_object, "status", "containerStatuses") or []:
        terminated = _get_in(cs, "lastState", "terminated") or {}
        if terminated.get("reason") == "OOMKilled" or terminated.get("exitCode") == 137:
            return DetectionResult(
                matched=True,
                incident_type="OOMKilled",
                severity="critical",
                resource_kind="Pod",
                resource_name=name,
                resource_namespace=ns,
                title=f"{_resource_desc('Pod', name, ns)} was OOMKilled",
                evidence={
                    "container": cs.get("name"),
                    "exit_code": terminated.get("exitCode"),
                    "reason": terminated.get("reason"),
                },
            )
    return DetectionResult(
        matched=False,
        incident_type="OOMKilled",
        severity="critical",
        resource_kind="Pod",
        resource_name=name,
        resource_namespace=ns,
        title="",
        evidence={},
    )


@detection_rule
def pending(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    if event.resource_kind != "Pod":
        return None
    name, ns = event.resource_name, event.resource_namespace
    phase = _get_in(event.raw_object, "status", "phase")
    if phase != "Pending":
        return DetectionResult(
            matched=False,
            incident_type="Pending",
            severity="warning",
            resource_kind="Pod",
            resource_name=name,
            resource_namespace=ns,
            title="",
            evidence={},
        )
    creation_ts = _get_in(event.raw_object, "metadata", "creationTimestamp")
    age = _age_seconds(creation_ts, datetime.now(timezone.utc))
    if age is None or age < PENDING_THRESHOLD_SECONDS:
        # Still Pending, but too soon to call it stuck — don't create or
        # resolve anything yet.
        return None
    return DetectionResult(
        matched=True,
        incident_type="Pending",
        severity="warning",
        resource_kind="Pod",
        resource_name=name,
        resource_namespace=ns,
        title=f"{_resource_desc('Pod', name, ns)} has been Pending for over 60 seconds",
        evidence={"pending_seconds": round(age)},
    )


@detection_rule
def not_ready(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    if event.resource_kind != "Node":
        return None
    name = event.resource_name
    conditions = _get_in(event.raw_object, "status", "conditions") or []
    ready_cond = next((c for c in conditions if c.get("type") == "Ready"), None)
    ready_status = ready_cond.get("status") if ready_cond else None
    if ready_status == "True":
        return DetectionResult(
            matched=False,
            incident_type="NotReady",
            severity="critical",
            resource_kind="Node",
            resource_name=name,
            resource_namespace=None,
            title="",
            evidence={},
        )
    return DetectionResult(
        matched=True,
        incident_type="NotReady",
        severity="critical",
        resource_kind="Node",
        resource_name=name,
        resource_namespace=None,
        title=f"{_resource_desc('Node', name, None)} is NotReady",
        evidence={
            "ready_status": ready_status,
            "message": ready_cond.get("message") if ready_cond else None,
        },
    )


@detection_rule
def evicted(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    if event.resource_kind != "Pod":
        return None
    name, ns = event.resource_name, event.resource_namespace
    status = event.raw_object.get("status") or {}
    if status.get("phase") == "Failed" and status.get("reason") == "Evicted":
        return DetectionResult(
            matched=True,
            incident_type="Evicted",
            severity="warning",
            resource_kind="Pod",
            resource_name=name,
            resource_namespace=ns,
            title=f"{_resource_desc('Pod', name, ns)} was Evicted",
            evidence={"message": status.get("message")},
        )
    return DetectionResult(
        matched=False,
        incident_type="Evicted",
        severity="warning",
        resource_kind="Pod",
        resource_name=name,
        resource_namespace=ns,
        title="",
        evidence={},
    )


@detection_rule
def probe_failure(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    if event.resource_kind != "Event":
        return None
    obj = event.raw_object
    if obj.get("reason") != "Unhealthy":
        return None
    # A K8s Event is an immutable record of something that already happened
    # — there's no corresponding "probe passed again" event to key a
    # resolution off, so this rule only ever creates, never resolves.
    involved = obj.get("involvedObject") or {}
    kind = involved.get("kind") or "Unknown"
    name = involved.get("name") or "unknown"
    ns = involved.get("namespace")
    return DetectionResult(
        matched=True,
        incident_type="ProbeFailure",
        severity="warning",
        resource_kind=kind,
        resource_name=name,
        resource_namespace=ns,
        title=f"{_resource_desc(kind, name, ns)} failed a health probe",
        evidence={"message": obj.get("message"), "count": obj.get("count")},
    )


@detection_rule
def deployment_rollout_stuck(
    event: ClusterEvent, state: dict[str, Any]
) -> Optional[DetectionResult]:
    if event.resource_kind != "Deployment":
        return None
    name, ns = event.resource_name, event.resource_namespace
    conditions = _get_in(event.raw_object, "status", "conditions") or []
    progressing = next((c for c in conditions if c.get("type") == "Progressing"), None)
    if progressing is None:
        return None
    if progressing.get("status") == "False":
        return DetectionResult(
            matched=True,
            incident_type="DeploymentRolloutStuck",
            severity="critical",
            resource_kind="Deployment",
            resource_name=name,
            resource_namespace=ns,
            title=f"{_resource_desc('Deployment', name, ns)} rollout is stuck",
            evidence={"reason": progressing.get("reason"), "message": progressing.get("message")},
        )
    return DetectionResult(
        matched=False,
        incident_type="DeploymentRolloutStuck",
        severity="critical",
        resource_kind="Deployment",
        resource_name=name,
        resource_namespace=ns,
        title="",
        evidence={},
    )


@detection_rule
def replica_mismatch(event: ClusterEvent, state: dict[str, Any]) -> Optional[DetectionResult]:
    # Scoped to Deployment only: ReplicaSet/StatefulSet events for the same
    # rollout would otherwise reflect the same underlying mismatch and
    # create redundant incidents for one root cause.
    if event.resource_kind != "Deployment":
        return None
    name, ns = event.resource_name, event.resource_namespace
    key = f"{ns}/{name}"
    spec_replicas = _get_in(event.raw_object, "spec", "replicas")
    if spec_replicas is None:
        return None
    ready_replicas = _get_in(event.raw_object, "status", "readyReplicas") or 0
    now = datetime.now(timezone.utc)

    if spec_replicas == ready_replicas:
        state.pop(key, None)
        return DetectionResult(
            matched=False,
            incident_type="ReplicaMismatch",
            severity="warning",
            resource_kind="Deployment",
            resource_name=name,
            resource_namespace=ns,
            title="",
            evidence={},
        )

    first_seen = state.get(key)
    if first_seen is None:
        state[key] = now
        return None  # just started mismatching — wait to see if it persists

    elapsed = (now - first_seen).total_seconds()
    if elapsed < REPLICA_MISMATCH_THRESHOLD_SECONDS:
        return None

    return DetectionResult(
        matched=True,
        incident_type="ReplicaMismatch",
        severity="warning",
        resource_kind="Deployment",
        resource_name=name,
        resource_namespace=ns,
        title=(
            f"{_resource_desc('Deployment', name, ns)} has a replica mismatch "
            f"({ready_replicas}/{spec_replicas} ready) for over 60 seconds"
        ),
        evidence={
            "spec_replicas": spec_replicas,
            "ready_replicas": ready_replicas,
            "mismatched_for_seconds": round(elapsed),
        },
    )


# --------------------------------------------------------------------------
# DB reconciliation
# --------------------------------------------------------------------------

FIND_OPEN_INCIDENT_SQL = """
SELECT id FROM incidents
WHERE cluster_id = $1
  AND resource_kind = $2
  AND resource_name = $3
  AND resource_namespace IS NOT DISTINCT FROM $4
  AND incident_type = $5
  AND status != 'resolved'
ORDER BY detected_at DESC
LIMIT 1
"""

INSERT_INCIDENT_SQL = """
INSERT INTO incidents (
    id, cluster_id, incident_type, severity, resource_kind, resource_name,
    resource_namespace, status, title, evidence, detected_at, created_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $9::jsonb, $10, $11)
"""

RESOLVE_INCIDENT_SQL = """
UPDATE incidents SET status = 'resolved', resolved_at = $2 WHERE id = $1
"""


async def _find_open_incident(
    pool: asyncpg.Pool,
    cluster_id: str,
    resource_kind: str,
    resource_name: str,
    resource_namespace: Optional[str],
    incident_type: str,
) -> Optional[asyncpg.Record]:
    return await pool.fetchrow(
        FIND_OPEN_INCIDENT_SQL,
        cluster_id,
        resource_kind,
        resource_name,
        resource_namespace,
        incident_type,
    )


async def _create_incident(pool: asyncpg.Pool, event: ClusterEvent, result: DetectionResult) -> None:
    incident_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    evidence = [{"event_id": str(event.id), **result.evidence}]
    await pool.execute(
        INSERT_INCIDENT_SQL,
        incident_id,
        event.cluster_id,
        result.incident_type,
        result.severity,
        result.resource_kind,
        result.resource_name,
        result.resource_namespace,
        result.title,
        json.dumps(evidence),
        now,
        now,
    )
    logger.info(
        "incident_created",
        extra={
            "extra_fields": {
                "incident_id": str(incident_id),
                "incident_type": result.incident_type,
                "severity": result.severity,
                "resource_kind": result.resource_kind,
                "resource_name": result.resource_name,
                "resource_namespace": result.resource_namespace,
                "title": result.title,
            }
        },
    )


async def _resolve_incident(pool: asyncpg.Pool, incident_id: Any, result: DetectionResult) -> None:
    await pool.execute(RESOLVE_INCIDENT_SQL, incident_id, datetime.now(timezone.utc))
    logger.info(
        "incident_resolved",
        extra={
            "extra_fields": {
                "incident_id": str(incident_id),
                "incident_type": result.incident_type,
                "resource_kind": result.resource_kind,
                "resource_name": result.resource_name,
                "resource_namespace": result.resource_namespace,
            }
        },
    )


async def _process_event(pool: asyncpg.Pool, event: ClusterEvent) -> None:
    for rule in _RULES:
        state = _RULE_STATE[rule.__name__]
        try:
            result = rule(event, state)
        except Exception:
            logger.exception("rule_error", extra={"extra_fields": {"rule": rule.__name__}})
            continue

        if result is None:
            continue

        existing = await _find_open_incident(
            pool,
            event.cluster_id,
            result.resource_kind,
            result.resource_name,
            result.resource_namespace,
            result.incident_type,
        )

        if result.matched:
            if existing is None:
                await _create_incident(pool, event, result)
            # else: already open — avoid duplicates, leave it as-is.
        elif existing is not None:
            await _resolve_incident(pool, existing["id"], result)


# --------------------------------------------------------------------------
# Polling loop
# --------------------------------------------------------------------------


def _row_to_event(row: asyncpg.Record) -> ClusterEvent:
    return ClusterEvent(
        id=row["id"],
        cluster_id=row["cluster_id"],
        event_type=row["event_type"],
        resource_kind=row["resource_kind"],
        resource_name=row["resource_name"],
        resource_namespace=row["resource_namespace"],
        resource_status=json.loads(row["resource_status"]) if row["resource_status"] else None,
        raw_object=json.loads(row["raw_object"]),
        timestamp=row["timestamp"],
        created_at=row["created_at"],
    )


async def create_db_pool() -> asyncpg.Pool:
    return await asyncpg.create_pool(dsn=DATABASE_URL, min_size=1, max_size=5)


async def poll_loop(pool: asyncpg.Pool, stop_event: asyncio.Event) -> None:
    # A (created_at, id) compound cursor, not created_at alone: two rows can
    # share the same created_at value (Postgres now() has finite precision
    # under fast concurrent inserts), and a plain "created_at > last_seen"
    # watermark can silently skip a row that lands exactly on the boundary.
    last_seen: tuple[datetime, uuid.UUID] = (datetime.now(timezone.utc), uuid.UUID(int=0))

    while not stop_event.is_set():
        rows = await pool.fetch(
            """
            SELECT * FROM cluster_events
            WHERE (created_at, id) > ($1, $2)
            ORDER BY created_at ASC, id ASC
            """,
            last_seen[0],
            last_seen[1],
        )
        for row in rows:
            event = _row_to_event(row)
            await _process_event(pool, event)
            last_seen = (row["created_at"], row["id"])

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=POLL_INTERVAL_SECONDS)
        except asyncio.TimeoutError:
            pass


async def run_detector(stop_event: asyncio.Event) -> None:
    pool = await create_db_pool()
    logger.info(
        "detector_starting",
        extra={
            "extra_fields": {
                "rule_count": len(_RULES),
                "poll_interval_seconds": POLL_INTERVAL_SECONDS,
            }
        },
    )
    try:
        await poll_loop(pool, stop_event)
    finally:
        await pool.close()
        logger.info("detector_stopped")
