# Cluster Watcher

Streams live Kubernetes events into the `cluster_events` table — the
"Collect" step of the 9-step data flow in the root
[CLAUDE.md](../../CLAUDE.md). This is a long-running daemon, not a one-shot
script: once started it watches forever and never exits on its own.

## What's in here

| File | Purpose |
|---|---|
| `watcher.py` | All the actual logic: the 13 resource specs, the per-resource watch loop (thread + asyncio bridge), event normalization into `ClusterEvent`, the DB insert, structured JSON logging, the reconnect/backoff behavior, and the periodic reconciliation loop (see below). |
| `main.py` | Thin entry point — sets up logging, wires `SIGINT`/`SIGTERM` to a shutdown flag, and calls into `watcher.run_watchers()`. This is the file you actually run. |
| `__init__.py` | Empty — makes `watcher` an importable package (`services.watcher`). |

## What it watches

One watch per resource kind, running concurrently: **Pod, Deployment, Node,
Event, Service, ReplicaSet, StatefulSet, DaemonSet,
PersistentVolumeClaim, Ingress, HorizontalPodAutoscaler, Job, CronJob.**

For every `ADDED`/`MODIFIED`/`DELETED` change on any of these, it writes one
row to `cluster_events` (see
[services/api_gateway/db/README.md](../api_gateway/db/README.md) for the
schema) — the resource's kind/name/namespace, its status object, the full
raw object as evidence, and when the watcher observed it.

## Prerequisites

1. A running Kubernetes cluster with a valid kubeconfig context (the kind
   cluster from [infra/kind-cluster.yaml](../../infra/kind-cluster.yaml)).
2. Postgres running with the schema applied — see
   [services/api_gateway/db/README.md](../api_gateway/db/README.md) (`docker
   compose -f infra/docker-compose.yml up -d`, then `migrate.py`).
3. Python deps installed (`kubernetes`, `asyncpg`, `pydantic` from
   `requirements.txt`) in an activated virtualenv.

## Running it

From the repo root:
```bash
DATABASE_URL=postgresql://sre:devpassword@localhost:5432/k8s_sre python -m services.watcher.main
```
`DATABASE_URL` defaults to that same value if omitted — only needed when
pointing at something else.

You'll immediately see a burst of `ADDED` events as it does its first pass
over everything already in the cluster (existing nodes, services, pods,
recent Events, etc.), then it goes quiet except for actual changes going
forward. **This is expected — it does not exit.** It's meant to run
continuously, the same way it eventually will as a long-lived process
alongside the API Gateway.

### Running it without blocking your terminal

Running the foreground command from above locks that terminal for as long
as the watcher is alive (expected — see above). To get your prompt back
immediately, kill any instance that might already be running, then start it
backgrounded with its output going to a file:

```bash
pkill -f "services.watcher.main"

DATABASE_URL=postgresql://sre:devpassword@localhost:5432/k8s_sre python -m services.watcher.main > /tmp/watcher.log 2>&1 &

tail -f /tmp/watcher.log     # watch its output whenever you want; Ctrl+C just stops tailing, not the watcher
```
The `pkill` first isn't optional cleanup — without it you can end up with
two watcher processes both inserting the same events into `cluster_events`.
Or just open a second terminal and leave it running there in the foreground
— simplest option if you don't need it backgrounded.

### Stopping it

`Ctrl+C` in its terminal (or `kill <pid>` / `pkill -f services.watcher.main`
if backgrounded). `main.py` catches `SIGINT`/`SIGTERM` and asks every watch
loop to stop — but each one only checks that request between events, or
after its periodic ~5 minute reconnect (`WATCH_TIMEOUT_SECONDS` in
`watcher.py`), so a watch on a quiet resource kind can take a little while
to actually notice and exit. That's an accepted limitation for Phase 0, not
a bug — cleanly interrupting a blocking socket read from another thread
isn't something Python does well, so this waits for a natural checkpoint
instead of forcing it.

## Verifying it's actually working

```bash
# Kind cluster and postgres must be running
DATABASE_URL=postgresql://sre:devpassword@localhost:5432/k8s_sre python -m services.watcher.main

# In another terminal:
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "SELECT count(*) FROM cluster_events;"
# Should show increasing count

docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "SELECT resource_kind, count(*) FROM cluster_events GROUP BY resource_kind;"

# Create a test pod and verify capture
kubectl run test-nginx --image=nginx
sleep 5
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "SELECT resource_kind, resource_name, event_type FROM cluster_events WHERE resource_name='test-nginx' ORDER BY timestamp DESC LIMIT 5;"
kubectl delete pod test-nginx
```

The `GROUP BY resource_kind` query should show rows for most/all of the 13
kinds — if one is completely missing, check the watcher's own log output for
a `watch_disconnected` line for that `resource_kind`. The `count(*)` query
increasing between runs (even with no manual `kubectl` activity) confirms
`Event` objects and periodic status updates are still flowing in on their
own. The `test-nginx` query should show at least an `ADDED` row once the pod
is created, and `MODIFIED` rows as it schedules, pulls its image, and starts
running — `kubectl delete pod test-nginx` afterward should produce a
`DELETED` row too.

## Reconciliation — fixing "ghost" resources

Pure event-sourcing has a real gap: `cluster_events` only reflects reality
if the Watcher was actually running to observe every change. If a pod gets
deleted while this process is down (closed terminal, machine asleep,
crashed), no `DELETED` row is ever written for it — and every downstream
reader (the API Gateway's `/api/v1/cluster/health`, the dashboard) keeps
counting a pod that no longer exists, forever. This isn't hypothetical: it's
exactly what happened to test pods created across different sessions of
this project, and it's why the dashboard once reported more pods than
`kubectl get pods -A` actually showed.

The fix is `reconcile_loop()`, running as one more concurrent task alongside
the 13 watches: every `RECONCILE_INTERVAL_SECONDS` (default 300 = 5 minutes,
env-overridable), for every resource kind except `Event` (a K8s Event is a
historical record that expires on its own — "is this Event still alive"
isn't a meaningful question the way it is for a Pod or Node), it:

1. Does a plain `LIST` straight from the Kubernetes API — not a watch, just
   "what exists right now."
2. Compares that against what `cluster_events` currently believes is alive
   (each resource's latest non-`DELETED` row).
3. For anything we think is alive that the fresh list doesn't contain,
   synthesizes and inserts a `DELETED` event with
   `raw_object: {"reconciled": true, "reason": "..."}` marking it as a
   correction rather than an observed real-time event, and logs a
   `reconciled_ghost_resource` line.

This runs sequentially through all 12 reconciled kinds every cycle (not
concurrently) — it's not latency-sensitive the way live watching is, so
there's no reason to spend extra threads on it. Reusing the same
`ThreadPoolExecutor` as the watches (sized with a few spare slots
specifically for this) keeps it from needing its own pool.

## Design notes / gotchas

- **Why threads, not pure asyncio**: the `kubernetes` client's
  `watch.Watch()` is a blocking generator, not asyncio-native. Each resource
  kind's watch loop runs in its own worker thread (a dedicated
  `ThreadPoolExecutor` sized for all 13 — *not* asyncio's default executor,
  which is sized off CPU count and could silently serialize/starve them on a
  low-core machine); each observed event is hopped back onto the event loop
  with `asyncio.run_coroutine_threadsafe` so the actual database write
  happens where the asyncpg pool lives.
- **No resourceVersion is persisted across reconnects.** Every reconnect
  (whether from an error or the periodic timeout) does a fresh LIST + watch,
  which re-emits `ADDED` for everything that already exists — so you'll see
  another burst of `ADDED` events after any disconnect, not just on first
  startup. That's expected, not a duplicate-detection bug; resuming from a
  bookmarked resourceVersion is a later refinement, not a Phase 0 goal.
- **A database write failure reconnects the whole watch**, not just that
  one insert. An `asyncpg` error propagates out of the watch loop the same
  way a network disconnect would, triggering the same backoff-and-retry
  path. Intentionally simple for now — per-event retry logic can come later
  if it turns out to matter.
- **Backoff**: 1s initial, doubling up to a 60s cap, with up to 1s of random
  jitter added so that if multiple resource kinds disconnect at the same
  moment (e.g. the whole API server blips), they don't all retry in
  lockstep. A *clean* disconnect (the periodic timeout elapsing normally)
  resets the backoff and reconnects immediately — only real errors slow
  down.
