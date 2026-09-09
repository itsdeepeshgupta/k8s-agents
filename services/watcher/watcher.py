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
- Reconciliation exists because pure event-sourcing has a real gap: if this
  process isn't running at the moment a resource gets deleted, no DELETED
  row is ever written for it, and every downstream reader (the API
  Gateway's cluster health, the dashboard) keeps treating it as alive
  forever — a permanent "ghost". reconcile_loop() periodically does a fresh
  LIST straight from the Kubernetes API per resource kind and synthesizes a
  DELETED event for anything we think is alive that the fresh list doesn't
  contain. This was found in practice, not hypothetically: a dev machine
  going to sleep between sessions left several test pods' deletions
  unobserved.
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
# None means "use kubeconfig's current-context" (unchanged default behavior).
KUBECONFIG_CONTEXT = os.environ.get("KUBECONFIG_CONTEXT") or None

RECONCILE_INTERVAL_SECONDS = float(os.environ.get("RECONCILE_INTERVAL_SECONDS", "300"))

# Kubernetes Events are historical records that expire/GC on their own —
# "is this specific Event still alive" isn't a meaningful question the way
# it is for a Pod or Node, so reconciliation skips this kind entirely.
RECONCILE_EXCLUDED_KINDS = {"Event"}


@dataclass(frozen=True)
class ResourceSpec:
    kind: str
    api_class: Callable[[client.ApiClient], Any]
    list_method_name: str


RESOURCE_SPECS: list[ResourceSpec] = [
    ResourceSpec("Pod", client.CoreV1Api, "list_pod_for_all_namespaces"),
    ResourceSpec("Deployment", client.AppsV1Api, "list_deployment_for_all_namespaces"),
    ResourceSpec("Node", client.CoreV1Api, "list_node"),
    ResourceSpec("Namespace", client.CoreV1Api, "list_namespace"),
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
    # Multi-cluster works by running one Watcher process per cluster, each
    # pointed at a different kubeconfig context and tagged with its own
    # CLUSTER_ID — every row it writes carries that cluster_id, so a single
    # shared Postgres + API Gateway can serve all of them distinctly. E.g.:
    #   CLUSTER_ID=dev  KUBECONFIG_CONTEXT=kind-dev  python -m services.watcher.main
    #   CLUSTER_ID=prod KUBECONFIG_CONTEXT=kind-prod python -m services.watcher.main
    try:
        config.load_incluster_config()
        logger.info("kube_config_loaded", extra={"extra_fields": {"source": "in_cluster"}})
    except config.ConfigException:
        config.load_kube_config(context=KUBECONFIG_CONTEXT)
        logger.info(
            "kube_config_loaded",
            extra={
                "extra_fields": {
                    "source": "kubeconfig",
                    "context": KUBECONFIG_CONTEXT or "current-context",
                }
            },
        )


async def create_db_pool() -> asyncpg.Pool:
    return await asyncpg.create_pool(dsn=DATABASE_URL, min_size=1, max_size=len(RESOURCE_SPECS) + 3)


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


# --------------------------------------------------------------------------
# Reconciliation — corrects "ghost" resources the watch stream alone can
# miss deleting (see the module docstring).
# --------------------------------------------------------------------------

FIND_GHOSTS_SQL = """
SELECT DISTINCT ON (resource_name, resource_namespace)
    resource_name, resource_namespace, event_type
FROM cluster_events
WHERE resource_kind = $1
ORDER BY resource_name, resource_namespace, timestamp DESC, id DESC
"""


async def _find_ghosts(
    pool: asyncpg.Pool, resource_kind: str, live_keys: set[tuple[str, Optional[str]]]
) -> list[tuple[str, Optional[str]]]:
    rows = await pool.fetch(FIND_GHOSTS_SQL, resource_kind)
    ghosts = []
    for row in rows:
        if row["event_type"] == "DELETED":
            continue
        key = (row["resource_name"], row["resource_namespace"])
        if key not in live_keys:
            ghosts.append(key)
    return ghosts


def _reconcile_once_sync(
    spec: ResourceSpec,
    api_client: client.ApiClient,
    pool: asyncpg.Pool,
    loop: asyncio.AbstractEventLoop,
) -> None:
    """Runs in a worker thread: one fresh LIST + ghost sweep for one kind."""
    api = spec.api_class(api_client)
    list_func = getattr(api, spec.list_method_name)
    response = list_func()

    live_keys: set[tuple[str, Optional[str]]] = set()
    for item in response.items:
        metadata = getattr(item, "metadata", None)
        name = getattr(metadata, "name", None) if metadata else None
        namespace = getattr(metadata, "namespace", None) if metadata else None
        if name:
            live_keys.add((name, namespace))

    ghosts_future = asyncio.run_coroutine_threadsafe(
        _find_ghosts(pool, spec.kind, live_keys), loop
    )
    ghosts = ghosts_future.result(timeout=30)

    for name, namespace in ghosts:
        event = ClusterEvent(
            cluster_id=CLUSTER_ID,
            event_type="DELETED",
            resource_kind=spec.kind,
            resource_name=name,
            resource_namespace=namespace,
            resource_status=None,
            raw_object={
                "reconciled": True,
                "reason": (
                    "Not found in a fresh LIST during reconciliation — likely deleted "
                    "while the watcher wasn't running to observe the real DELETE event."
                ),
            },
            timestamp=datetime.now(timezone.utc),
        )
        insert_future = asyncio.run_coroutine_threadsafe(insert_cluster_event(pool, event), loop)
        insert_future.result(timeout=10)
        logger.warning(
            "reconciled_ghost_resource",
            extra={
                "extra_fields": {
                    "resource_kind": spec.kind,
                    "resource_name": name,
                    "resource_namespace": namespace,
                }
            },
        )


async def reconcile_loop(
    pool: asyncpg.Pool,
    api_client: client.ApiClient,
    executor: ThreadPoolExecutor,
    stop_event: asyncio.Event,
) -> None:
    loop = asyncio.get_running_loop()
    specs = [spec for spec in RESOURCE_SPECS if spec.kind not in RECONCILE_EXCLUDED_KINDS]

    while not stop_event.is_set():
        for spec in specs:
            if stop_event.is_set():
                break
            try:
                await loop.run_in_executor(executor, _reconcile_once_sync, spec, api_client, pool, loop)
            except Exception:
                logger.exception(
                    "reconcile_error", extra={"extra_fields": {"resource_kind": spec.kind}}
                )

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=RECONCILE_INTERVAL_SECONDS)
        except asyncio.TimeoutError:
            pass


async def run_watchers(stop_event: asyncio.Event) -> None:
    load_k8s_config()
    pool = await create_db_pool()
    api_client = client.ApiClient()
    # A dedicated pool sized for every resource kind (permanently occupied by
    # the watch loops) plus a few spare slots for the reconcile loop's
    # occasional, one-at-a-time LIST calls — never starved by asyncio's
    # default executor, which is sized off CPU count and can be far smaller.
    executor = ThreadPoolExecutor(
        max_workers=len(RESOURCE_SPECS) + 3, thread_name_prefix="k8s-watch"
    )

    logger.info(
        "watcher_starting",
        extra={
            "extra_fields": {
                "resource_kinds": len(RESOURCE_SPECS),
                "reconcile_interval_seconds": RECONCILE_INTERVAL_SECONDS,
            }
        },
    )
    try:
        tasks = [
            asyncio.create_task(
                watch_resource(spec, pool, api_client, executor, stop_event),
                name=f"watch-{spec.kind}",
            )
            for spec in RESOURCE_SPECS
        ]
        tasks.append(
            asyncio.create_task(
                reconcile_loop(pool, api_client, executor, stop_event), name="reconcile"
            )
        )
        await asyncio.gather(*tasks)
    finally:
        executor.shutdown(wait=False)
        await pool.close()
        logger.info("watcher_stopped")
