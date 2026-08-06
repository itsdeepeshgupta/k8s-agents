# Database layer — guide

The PostgreSQL schema for the event-sourced core described in the root
[CLAUDE.md](../../../CLAUDE.md): every Kubernetes event the Watcher sees gets
stored immutably, incidents get detected from those events, and agents
record their investigation findings against an incident. This file covers
what each piece is for and how to actually run it.

## What's in here (and what's related elsewhere)

| File | Purpose |
|---|---|
| `schema.sql` | The actual SQL — `CREATE TABLE`/`CREATE INDEX` statements for `cluster_events`, `incidents`, `findings`. This is the source of truth for the database structure. |
| `migrate.py` | A small script that reads `schema.sql` and executes it against whatever database `DATABASE_URL` points to. Since every statement in `schema.sql` is `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`, running it again on a database that already has the tables is a no-op — safe to re-run any time. |
| `__init__.py` | Empty — just makes `db` an importable Python package (`services.api_gateway.db`). |
| [`../../../schemas/events.py`](../../../schemas/events.py) | Not in this folder, but directly tied to it: Pydantic models (`ClusterEvent`, `Incident`, `Finding`) that mirror these three tables column-for-column. Code elsewhere in the project (the Watcher, agents, the API Gateway's endpoints) should build/validate data with these models before it ever touches the database, rather than passing raw dicts around. |

## Running it

**1. Start Postgres** (from the repo root):
```bash
docker compose -f infra/docker-compose.yml up -d
```
This runs `pgvector/pgvector:pg16` per `infra/docker-compose.yml`, with the
database/user/password already baked in (`k8s_sre` / `sre` / `devpassword`).

**2. Get a Python environment with the dependencies installed.** If you
don't have one yet:
```bash
python3 -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```
(On Debian/Ubuntu-based WSL, if `pip install` fails with
`externally-managed-environment` even inside an activated `.venv`, the venv
itself likely wasn't created properly — check with `which pip`; if it's not
under `.venv/bin`, install `python3.12-venv` via `apt`, delete `.venv`, and
recreate it. See the Gotchas below.)

**3. Run the migration:**
```bash
DATABASE_URL=postgresql://sre:devpassword@localhost:5432/k8s_sre python services/api_gateway/db/migrate.py
```
`DATABASE_URL` defaults to that exact value if you don't set it — the env
var only matters once you're pointing at a different database (a different
port, a remote Postgres, etc).

You should see:
```
Applied schema.sql to postgresql://sre:devpassword@localhost:5432/k8s_sre
```

**4. Verify the tables exist**, going through the container rather than a
local `psql` (see Gotchas — a bare local `psql` won't find the server, since
Postgres is running inside Docker, not on the host):
```bash
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "\dt"
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "\d cluster_events"
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "\d incidents"
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "\d findings"
```
`\dt` should list all three tables; each `\d <table>` should show its
columns, indexes, and (for `findings`) the foreign key to `incidents`.

## What each table is actually for

- **`cluster_events`** — the raw material. Every time the Watcher (a later
  Phase 0 task) sees a Kubernetes object get added, modified, or deleted, it
  writes one row here: what kind of change (`event_type`), what resource
  (`resource_kind`/`resource_name`/`resource_namespace`), the resource's
  current status, and the full raw object as `JSONB` for evidence. This
  table is never updated or deleted from — it's an append-only log, which is
  what makes this an "event-sourced" system: everything else is derived from
  it, and nothing is ever silently overwritten.
- **`incidents`** — a detected problem, created by the (rule-based)
  Incident Detection Agent once it recognizes a pattern in `cluster_events`
  (a `CrashLoopBackOff`, a `Pending` pod that won't schedule, etc.).
  `evidence` holds references back to the specific `cluster_events` rows
  that led to this incident being raised, so every incident is traceable to
  the raw data that justified it. `status` tracks it through its lifecycle
  (`open` → `investigating` → `resolved`).
- **`findings`** — what an investigating agent concluded about an incident.
  Root Cause Analysis, Log Analysis, and the other specialist agents each
  write one or more rows here per incident they look at, tagged with their
  own `agent_name` so you can tell which agent said what. `ON DELETE CASCADE`
  on the foreign key means deleting an incident cleans up its findings
  automatically — there's no such thing as an orphaned finding pointing at a
  nonexistent incident.

## Gotchas hit while setting this up

- **A bare `psql` on the WSL host won't find the database.** Postgres runs
  *inside* the `k8s-sre-postgres` Docker container, not on the WSL host
  itself — there's no local Unix socket at
  `/var/run/postgresql/.s.PGSQL.5432` for a host-installed `psql` to connect
  to. Always go through the container: `docker exec -it $(docker ps -q -f
  name=postgres) psql -U sre -d k8s_sre`.
- **`pip install` failing with `externally-managed-environment` even with
  `(.venv)` showing in the prompt** almost always means the venv was created
  without a working `pip` — on Debian/Ubuntu, `python3 -m venv` needs the
  `python3-venv` (or version-specific `python3.12-venv`) package to bundle
  pip. Without it, activation can still set `VIRTUAL_ENV` and show `(.venv)`,
  but `pip`/`python` on `PATH` silently fall back to the system install.
  Check with `which pip` — if it's not under `.venv/bin/`, `sudo apt install
  python3.12-venv`, delete `.venv`, and recreate it.
- **Don't use `--break-system-packages`** to work around the above — it
  installs into the system Python and risks breaking OS-level tooling that
  depends on it. Fix the venv instead.
- **`schema.sql` is idempotent by design** (`IF NOT EXISTS` everywhere), so
  re-running `migrate.py` against a database that already has these tables
  is always safe — useful when you're not sure if a previous run succeeded.
