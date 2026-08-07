"""Cluster Watcher: streams Kubernetes watch events into cluster_events.

Design notes:

- The official `kubernetes` client (unlike `kubernetes_asyncio`) is
  synchronous — `watch.Watch().stream()` is a blocking generator. To honor
  "each resource type runs in its own asyncio task" without adding a second
  client library, each task runs its blocking watch loop in a dedicated
  worker thread via `loop.run_in_executor`, and hands each event back to the
  event loop with `asyncio.run_coroutine_threadsafe` so the actual DB insert
  happens on the loop that owns the asyncpg pool.
- No resourceVersion is persisted across reconnects — every reconnect does a
  fresh LIST + watch "from now", which re-emits ADDED events for
  already-existing objects. That's expected/standard behavior for a simple
  watcher and is fine for Phase 0; resuming from a bookmarked resourceVersion
  is a refinement for later.
- A DB insert failure surfaces as an exception from the blocking watch loop,
  which triggers the same reconnect-with-backoff path as a real disconnect.
  That's an intentional simplification for now rather than per-event retry
  logic.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import random
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Optional

import asyncpg
from kubernetes import client, config, watch

from schemas.events import ClusterEvent

logger = logging.getLogger("watcher")
events_logger = logging.getLogger("watcher.events")

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://sre:devpassword@localhost:5432/k8s_sre"
)

# How long the server keeps a single watch connection open before it ends on
# its own — bounds worst-case shutdown latency and forces periodic
# reconnects rather than one arbitrarily long-lived connection per resource.
WATCH_TIMEOUT_SECONDS = 300

INITIAL_BACKOFF_SECONDS = 1.0
MAX_BACKOFF_SECONDS = 60.0
BACKOFF_FACTOR = 2.0

CLUSTER_ID = os.environ.get("CLUSTER_ID", "local")


@dataclass(frozen=True)
class ResourceSpec:
    kind: str
    api_class: Callable[[client.ApiClient], Any]
    list_method_name: str


RESOURCE_SPECS: list[ResourceSpec] = [
    ResourceSpec("Pod", client.CoreV1Api, "list_pod_for_all_namespaces"),
    ResourceSpec("Deployment", client.AppsV1Api, "list_deployment_for_all_namespaces"),
    ResourceSpec("Node", client.CoreV1Api, "list_node"),
    ResourceSpec("Event", client.CoreV1Api, "list_event_for_all_namespaces"),
    ResourceSpec("Service", client.CoreV1Api, "list_service_for_all_namespaces"),
    ResourceSpec("ReplicaSet", client.AppsV1Api, "list_replica_set_for_all_namespaces"),
    ResourceSpec("StatefulSet", client.AppsV1Api, "list_stateful_set_for_all_namespaces"),
    ResourceSpec("DaemonSet", client.AppsV1Api, "list_daemon_set_for_all_namespaces"),
    ResourceSpec(
        "PersistentVolumeClaim",
        client.CoreV1Api,
        "list_persistent_volume_claim_for_all_namespaces",
    ),
    ResourceSpec("Ingress", client.NetworkingV1Api, "list_ingress_for_all_namespaces"),
    ResourceSpec(
        "HorizontalPodAutoscaler",
        client.AutoscalingV2Api,
        "list_horizontal_pod_autoscaler_for_all_namespaces",
    ),
    ResourceSpec("Job", client.BatchV1Api, "list_job_for_all_namespaces"),
    ResourceSpec("CronJob", client.BatchV1Api, "list_cron_job_for_all_namespaces"),
]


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


def load_k8s_config() -> None:
    try:
        config.load_incluster_config()
        logger.info("kube_config_loaded", extra={"extra_fields": {"source": "in_cluster"}})
    except config.ConfigException:
        config.load_kube_config()
        logger.info("kube_config_loaded", extra={"extra_fields": {"source": "kubeconfig"}})


async def create_db_pool() -> asyncpg.Pool:
    return await asyncpg.create_pool(dsn=DATABASE_URL, min_size=1, max_size=len(RESOURCE_SPECS) + 2)


INSERT_SQL = """
INSERT INTO cluster_events (
    id, cluster_id, event_type, resource_kind, resource_name,
    resource_namespace, resource_status, raw_object, timestamp, created_at
) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)
"""


async def insert_cluster_event(pool: asyncpg.Pool, event: ClusterEvent) -> None:
    async with pool.acquire() as conn:
        await conn.execute(
            INSERT_SQL,
            event.id,
            event.cluster_id,
            event.event_type,
            event.resource_kind,
            event.resource_name,
            event.resource_namespace,
            json.dumps(event.resource_status) if event.resource_status is not None else None,
            json.dumps(event.raw_object),
            event.timestamp,
            event.created_at,
        )


def _normalize_event(
    spec: ResourceSpec, raw_event: dict[str, Any], api_client: client.ApiClient
) -> Optional[ClusterEvent]:
    event_type = raw_event.get("type")
    if event_type not in ("ADDED", "MODIFIED", "DELETED"):
        # BOOKMARK / ERROR events aren't resource changes — nothing to store.
        return None

    obj = raw_event.get("object")
    if obj is None or isinstance(obj, client.V1Status):
        # The API returned an error object instead of the actual resource.
        logger.warning(
            "watch_event_error",
            extra={"extra_fields": {"resource_kind": spec.kind, "status": str(obj)}},
        )
        return None

    metadata = getattr(obj, "metadata", None)
    name = getattr(metadata, "name", None) if metadata else None
    namespace = getattr(metadata, "namespace", None) if metadata else None

    status_obj = getattr(obj, "status", None)
    resource_status = (
        api_client.sanitize_for_serialization(status_obj) if status_obj is not None else None
    )
    raw_object = api_client.sanitize_for_serialization(obj)

    return ClusterEvent(
        cluster_id=CLUSTER_ID,
        event_type=event_type,
        resource_kind=spec.kind,
        resource_name=name or "",
        resource_namespace=namespace,
        resource_status=resource_status,
        raw_object=raw_object,
        timestamp=datetime.now(timezone.utc),
    )


def _log_cluster_event(event: ClusterEvent) -> None:
    events_logger.info(
        "cluster_event",
        extra={
            "extra_fields": {
                "event_id": str(event.id),
                "cluster_id": event.cluster_id,
                "event_type": event.event_type,
                "resource_kind": event.resource_kind,
                "resource_name": event.resource_name,
                "resource_namespace": event.resource_namespace,
                "timestamp": event.timestamp.isoformat(),
            }
        },
    )


def _watch_loop_sync(
    spec: ResourceSpec,
    api_client: client.ApiClient,
    pool: asyncpg.Pool,
    loop: asyncio.AbstractEventLoop,
    stop_event: asyncio.Event,
) -> None:
    """Runs in a worker thread: blocking watch loop for one resource kind."""
    api = spec.api_class(api_client)
    list_func = getattr(api, spec.list_method_name)
    w = watch.Watch()
    try:
        for raw_event in w.stream(list_func, timeout_seconds=WATCH_TIMEOUT_SECONDS):
            if stop_event.is_set():
                w.stop()
                break

            event = _normalize_event(spec, raw_event, api_client)
            if event is None:
                continue

            future = asyncio.run_coroutine_threadsafe(insert_cluster_event(pool, event), loop)
            future.result(timeout=10)
            _log_cluster_event(event)
    finally:
        w.stop()


async def watch_resource(
    spec: ResourceSpec,
    pool: asyncpg.Pool,
    api_client: client.ApiClient,
    executor: ThreadPoolExecutor,
    stop_event: asyncio.Event,
) -> None:
    loop = asyncio.get_running_loop()
    backoff = INITIAL_BACKOFF_SECONDS

    while not stop_event.is_set():
        try:
            await loop.run_in_executor(
                executor, _watch_loop_sync, spec, api_client, pool, loop, stop_event
            )
            # A clean return means the watch ended on its own (the
            # WATCH_TIMEOUT_SECONDS elapsed) rather than an error — reconnect
            # immediately and reset the backoff.
            backoff = INITIAL_BACKOFF_SECONDS
            continue
        except Exception:
            logger.exception(
                "watch_disconnected", extra={"extra_fields": {"resource_kind": spec.kind}}
            )

        if stop_event.is_set():
            break

        sleep_for = backoff + random.uniform(0, 1)
        logger.warning(
            "watch_reconnecting",
            extra={
                "extra_fields": {"resource_kind": spec.kind, "retry_in_seconds": round(sleep_for, 1)}
            },
        )
        await asyncio.sleep(sleep_for)
        backoff = min(backoff * BACKOFF_FACTOR, MAX_BACKOFF_SECONDS)


async def run_watchers(stop_event: asyncio.Event) -> None:
    load_k8s_config()
    pool = await create_db_pool()
    api_client = client.ApiClient()
    # A dedicated pool sized for every resource kind, so 13 concurrent
    # blocking watch loops can never be starved by asyncio's default
    # executor (which is sized off CPU count and can be far smaller).
    executor = ThreadPoolExecutor(
        max_workers=len(RESOURCE_SPECS) + 2, thread_name_prefix="k8s-watch"
    )

    logger.info(
        "watcher_starting", extra={"extra_fields": {"resource_kinds": len(RESOURCE_SPECS)}}
    )
    try:
        tasks = [
            asyncio.create_task(
                watch_resource(spec, pool, api_client, executor, stop_event),
                name=f"watch-{spec.kind}",
            )
            for spec in RESOURCE_SPECS
        ]
        await asyncio.gather(*tasks)
    finally:
        executor.shutdown(wait=False)
        await pool.close()
        logger.info("watcher_stopped")
