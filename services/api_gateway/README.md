# API Gateway

The FastAPI service the dashboard (and anything else) talks to — REST
endpoints over `incidents`/`cluster_events`, plus a WebSocket that pushes new
ones the instant they're written. This is the "Approve" step's read side in
the 9-step data flow from the root [CLAUDE.md](../../CLAUDE.md): the
Watcher and Incident Detection Agent write, this serves.

For the database schema itself (tables, triggers, migration), see
[services/api_gateway/db/README.md](db/README.md) — this file only covers
the FastAPI app.

## What's in here

| File | Purpose |
|---|---|
| `main.py` | The actual app: routes, the WebSocket, the `pg_notify` listener, CORS, logging, the `asyncpg` pool. |
| `run.py` | Entry point — runs it with `uvicorn` on port 8000 with auto-reload. This is the file you actually run. |
| `db/` | Schema, migration script, and its own README — see there for the triggers this service's WebSocket depends on. |
| `__init__.py` | Empty — makes `api_gateway` an importable package (`services.api_gateway`). |

## Prerequisites

1. Postgres running with the schema applied — **specifically including the
   `notify_cluster_event`/`notify_incident` trigger functions**, which is
   easy to miss if you migrated before those were added (see Gotchas).
2. Python deps installed in an activated virtualenv (`fastapi`,
   `uvicorn[standard]`, `asyncpg`, `pydantic`, `websockets`, `httpx`).
3. Not required, but the REST endpoints and WebSocket are far more
   interesting with the [Watcher](../watcher/) and
   [Incident Detection Agent](../agents/) also running, so there's real data
   to serve.
4. For the `/api/v1/metrics/*` endpoints specifically: Prometheus reachable
   at `http://localhost:9090` (or wherever `PROMETHEUS_URL` points). This
   service runs as a host process, same as everything else here, not inside
   the cluster — it needs the same port-forward you'd use to browse
   Prometheus directly:
   ```bash
   kubectl port-forward -n monitoring svc/prometheus 9090:9090
   ```
   Without it, those three endpoints return `502` with a message telling you
   exactly that — see "How metrics are fetched" below.

## Running it

```bash
DATABASE_URL=postgresql://sre:devpassword@localhost:5432/k8s_sre python -m services.api_gateway.run
```
Serves on `http://localhost:8000`. `DATABASE_URL` defaults to that same
value if omitted. `run.py` enables `--reload`, so editing `main.py` restarts
the server automatically — you only need one instance running at a time;
there's no need to start a second one to pick up code changes.

## Endpoints

**`GET /health`** → `{"status": "ok", "version": "0.1.0"}` — liveness check,
no database access.

**`GET /api/v1/incidents`** — list incidents.
Query params: `status` (`open`/`investigating`/`resolved`, optional — 422 if
anything else), `limit` (default 50, max 500), `offset` (default 0).
Ordered newest-first by `detected_at`.

**`GET /api/v1/incidents/{id}`** — one incident plus its findings (joined
from the `findings` table). 404 if the id doesn't exist.

**`PATCH /api/v1/incidents/{id}`** — change an incident's status by hand.
Body: `{"status": "open" | "investigating" | "resolved"}`. This is
bookkeeping in our own database, not a cluster mutation, so it doesn't
conflict with CLAUDE.md's read-only rule. Setting `resolved` stamps
`resolved_at`; setting anything else clears it. If the underlying condition
is still true, the Incident Detection Agent just raises a fresh incident on
its next poll (its dedup key only matches against *open* incidents) — manual
and automatic resolution don't fight each other. 404 if the id doesn't
exist, 422 for any other status value.

**`GET /api/v1/events`** — recent cluster events.
Query params: `resource_kind`, `namespace` (both optional filters),
`limit` (default 50, max 1000). Ordered newest-first by `timestamp`.

**`GET /api/v1/cluster/health`** — a computed summary, not a stored row:
```json
{
  "total_nodes": 1, "ready_nodes": 1,
  "nodes": [{"name": "k8s-ai-sre-control-plane", "ready": true}],
  "total_pods": 16, "running_pods": 15, "pending_pods": 0, "failed_pods": 0,
  "unhealthy_pods": 1,
  "open_incidents_count": {"critical": 2, "warning": 6},
  "health_score": 0
}
```
`nodes`, `pending_pods`, and `unhealthy_pods` were added for the Phase 0
Task 7 dashboard (per-node Ready/NotReady display, the Pending bucket, and
telling a crash-looping pod apart from a genuinely healthy one — see below)
— all were already being computed internally for the aggregate counts,
just not returned.
See "How cluster health is computed" below for exactly how these numbers
come from an append-only event log rather than a "current state" table.

**`GET /api/v1/metrics/nodes`** — live instant CPU/memory/disk usage per
node, proxied from Prometheus (not stored anywhere of ours):
```json
[{"name": "k8s-ai-sre-control-plane", "cpu_percent": 12.4, "memory_percent": 61.2, "disk_percent": 18.7}]
```
Any value can be `null` if Prometheus has no data for that node yet.

**`GET /api/v1/metrics/nodes/{name}/history`** — time series for the same
three metrics, for charting. Query param: `minutes` (default 60, 5–1440).
`{name}` must look like a real Kubernetes object name (DNS-1123 subdomain,
enforced by a path regex) — 422 otherwise, before it ever reaches
Prometheus.

**`GET /api/v1/metrics/pods`** — top pods by CPU usage (cAdvisor via the
kubelet, same as the `kubernetes-cadvisor` Prometheus job in
`monitoring/manifests/prometheus.yaml`). Query param: `limit` (default 10,
max 100).
```json
[{"namespace": "default", "pod": "crash-test", "cpu_cores": 0.35, "memory_bytes": 104857600}]
```

All three metrics endpoints return `502` (with a message telling you to
check the port-forward) if Prometheus itself isn't reachable — see
"How metrics are fetched" below.

**`WebSocket GET /ws/events`** — connect and receive every new
event/incident as it's written, in real time, no polling:
```json
{"type": "event", "data": {"id": "...", "event_type": "MODIFIED", "resource_kind": "Pod", ...}}
{"type": "incident", "data": {"id": "...", "incident_type": "CrashLoopBackOff", "status": "open", ...}}
```
It's push-only — the server never expects the client to send anything.
See "How the WebSocket actually works" below.

## How cluster health is computed

There's no "current state" table — `cluster_events` is an append-only log of
every `ADDED`/`MODIFIED`/`DELETED` a resource has ever gone through. To get
*current* counts, the query pulls each resource's most recent row:
```sql
SELECT DISTINCT ON (resource_kind, resource_name, resource_namespace)
    resource_kind, resource_name, resource_namespace, event_type, resource_status
FROM cluster_events
WHERE resource_kind IN ('Node', 'Pod')
ORDER BY resource_kind, resource_name, resource_namespace, timestamp DESC, id DESC
```
then filters out anything whose latest row is a `DELETED` event (it existed,
but not anymore), and reads `Ready` off Node conditions / `phase` off Pod
status in Python — `phase == "Running"` → `running_pods`, `"Pending"` →
`pending_pods`, `"Failed"` → `failed_pods` (a pod in some other phase, e.g.
`Succeeded`, counts toward `total_pods` but none of the three buckets).

`health_score` starts at 100 and subtracts per **open** incident:
`critical` −20, `warning` −10, `info` −3, clamped to `[0, 100]`. It only
counts incidents currently `open`/`investigating` — a `resolved` one doesn't
affect the score, no matter how recently it cleared.

## How the WebSocket actually works

There's no polling loop here (unlike the Watcher and Incident Detection
Agent) — CLAUDE.md explicitly calls out Postgres `LISTEN`/`NOTIFY` as the
intended real-time mechanism before reaching for Redis, so that's what this
uses:

1. `db/schema.sql` defines `AFTER INSERT` (and `AFTER UPDATE`, for
   incidents) triggers that call `pg_notify(channel, small_json_payload)` —
   the database itself broadcasts on every write, regardless of which
   process did the writing.
2. On startup, this app opens **one dedicated `asyncpg` connection**
   (`app.state.listen_conn`) — not one borrowed from the pool, since `LISTEN`
   requires holding a connection open indefinitely — and registers a
   callback on both channels.
3. Every connected WebSocket client is tracked in `app.state.ws_clients`.
   When a `NOTIFY` arrives, the callback rebroadcasts it to all of them,
   wrapped as `{"type": "event"|"incident", "data": {...}}`.

The `NOTIFY` payloads are deliberately small — just id/type/kind/name/
namespace/timestamp, no `raw_object` or `evidence` — because Postgres caps
`NOTIFY` payloads at 8000 bytes, and a real Kubernetes object can easily
exceed that. If you need the full object for something a client received
over the WebSocket, fetch it via `GET /api/v1/events` or
`GET /api/v1/incidents/{id}`.

## How metrics are fetched

Unlike everything else in this file, `/api/v1/metrics/*` doesn't touch
Postgres at all — it proxies live PromQL queries to Prometheus (already
deployed in `monitoring/`) via `httpx`, using one shared `AsyncClient` held
in `app.state.http_client` for the app's lifetime.

- **Node CPU %**: `100 * (1 - avg by (node) (rate(node_cpu_seconds_total{mode="idle"}[5m])))`
- **Node memory %**: `100 * (1 - (node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes))`
- **Node disk %**: same shape, `node_filesystem_avail_bytes` / `node_filesystem_size_bytes` at `mountpoint="/"`
- **Pod CPU (cores)**: `sum by (namespace, pod) (rate(container_cpu_usage_seconds_total{container!="", container!="POD"}[5m]))`
- **Pod memory (bytes)**: `sum by (namespace, pod) (container_memory_working_set_bytes{container!="", container!="POD"})`

The `node` label on the node-exporter metrics comes from the relabeling in
`monitoring/manifests/prometheus.yaml`'s `node-exporter` scrape job (see
that file's own comments) — without it you'd only have an `instance` label
pointing at a pod IP, not a real node name to match against
`cluster_events`. The `namespace`/`pod` labels on the cAdvisor metrics need
no such relabeling — cAdvisor attaches them itself.

A connection failure to Prometheus (most commonly: the port-forward isn't
running) surfaces as a `502` with a message naming the exact
`kubectl port-forward` command to run — deliberately not a generic 500, so
it's obvious from the response alone what's wrong.

## Verifying it's actually working

```bash
curl http://localhost:8000/health
curl http://localhost:8000/api/v1/cluster/health
curl http://localhost:8000/api/v1/incidents
curl "http://localhost:8000/api/v1/events?limit=10"

# Mark one resolved by hand, then confirm it stuck
curl -X PATCH http://localhost:8000/api/v1/incidents/<id> \
  -H "Content-Type: application/json" -d '{"status": "resolved"}'

# Requires the Prometheus port-forward from Prerequisites
curl http://localhost:8000/api/v1/metrics/nodes
curl "http://localhost:8000/api/v1/metrics/nodes/k8s-ai-sre-control-plane/history?minutes=30"
curl "http://localhost:8000/api/v1/metrics/pods?limit=5"
```

For the WebSocket, in one terminal:
```bash
wscat -c ws://localhost:8000/ws/events
```
and in another, generate some activity:
```bash
kubectl run wstest --image=nginx
```
You should see `event` messages for the pod (and the Kubernetes `Event`
objects behind it — `Scheduled`, `Pulling`, `Pulled`, `Started`) appear in
the wscat terminal on their own within a second or two, no refresh needed.
Clean up afterward: `kubectl delete pod wstest`.

To confirm the WebSocket/broadcast side in isolation, without depending on
the Watcher, triggers, or any cluster activity at all:
```bash
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c \
  "SELECT pg_notify('cluster_events_channel', '{\"test\": true}');"
```
A connected wscat client should immediately show
`{"type":"event","data":{"test":true}}`.

## Gotchas hit while building this

- **Editing `db/schema.sql` after you've already migrated once means you
  must re-run the migration** for the change to take effect — it doesn't
  happen automatically just because the file changed. This bit us
  specifically with the `pg_notify` triggers: the WebSocket appeared to do
  nothing at all, `kubectl` activity included, until `migrate.py` was
  re-run. Confirm a given function/trigger actually exists with:
  ```bash
  docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "\df notify_cluster_event"
  ```
  (Not `\dy` — that lists Postgres *event triggers*, a different, rarer
  DDL-level feature; regular row triggers show up via `\df` on their
  function, or `\d <table_name>`.)
- **`python -m services.api_gateway.run` only works from the repo root** —
  same as every other entry point in this project. Run it from the wrong
  directory and you'll get `ModuleNotFoundError: No module named 'services'`.
- **`ModuleNotFoundError: No module named 'asyncpg'` usually means the
  virtualenv isn't activated in *that* terminal** — easy to miss since each
  terminal tab needs its own `source .venv/bin/activate`; a prompt without
  `(.venv)` in front is the tell.
- **You only need one running instance.** `run.py`'s `--reload` already
  restarts the server on code changes — there's no need to manually start a
  second one in another terminal (and doing so from a directory without the
  venv active is exactly how the previous two gotchas got hit together).
- **The server terminal doesn't log anything per broadcast** — only
  WebSocket connect/disconnect and HTTP requests are logged. A connected
  client actually receiving a message *is* the confirmation a broadcast
  happened; a quiet server terminal during that doesn't mean nothing's
  going on.
- **A Kubernetes pod phase of `"Running"` doesn't mean healthy.** Phase only
  tracks whether a container has ever started, not whether it's crash-
  looping — a `CrashLoopBackOff` pod still reports `phase: Running`. That's
  exactly why `unhealthy_pods` exists (Running-phase pods with a not-ready
  container) instead of trusting `running_pods` alone to mean "fine."
- **The `/api/v1/metrics/*` endpoints need their own port-forward**,
  separate from anything Postgres-related — Prometheus isn't reachable at
  `localhost:9090` without `kubectl port-forward -n monitoring svc/prometheus
  9090:9090` running. Forgetting it looks like a real bug (a 502 from every
  metrics call) but is just a missing prerequisite; the error message names
  the exact command to fix it.
