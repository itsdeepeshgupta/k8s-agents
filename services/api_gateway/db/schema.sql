-- Event-sourced core for the AI-Powered Kubernetes SRE Platform.
-- Every event is immutable; incidents and findings are derived from it.
-- Applied via services/api_gateway/db/migrate.py (DATABASE_URL env var).
-- gen_random_uuid() is built into PostgreSQL 13+ — no extension needed.

CREATE TABLE IF NOT EXISTS cluster_events (
    id                  UUID NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
    cluster_id          TEXT NOT NULL DEFAULT 'local',
    event_type          TEXT NOT NULL CHECK (event_type IN ('ADDED', 'MODIFIED', 'DELETED')),
    resource_kind       TEXT NOT NULL,
    resource_name       TEXT NOT NULL,
    resource_namespace  TEXT,
    resource_status     JSONB,
    raw_object          JSONB NOT NULL,
    timestamp           TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cluster_events_timestamp
    ON cluster_events (timestamp);

CREATE INDEX IF NOT EXISTS idx_cluster_events_resource
    ON cluster_events (resource_kind, resource_name);

CREATE TABLE IF NOT EXISTS incidents (
    id                  UUID NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
    cluster_id          TEXT NOT NULL DEFAULT 'local',
    incident_type       TEXT NOT NULL,
    severity            TEXT NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
    resource_kind       TEXT NOT NULL,
    resource_name       TEXT NOT NULL,
    resource_namespace  TEXT,
    status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved')),
    title               TEXT NOT NULL,
    evidence            JSONB NOT NULL DEFAULT '[]'::jsonb,
    detected_at         TIMESTAMPTZ NOT NULL,
    resolved_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_incidents_status
    ON incidents (status);

CREATE INDEX IF NOT EXISTS idx_incidents_detected_at
    ON incidents (detected_at);

CREATE TABLE IF NOT EXISTS findings (
    id            UUID NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id   UUID NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
    agent_name    TEXT NOT NULL,
    finding_type  TEXT NOT NULL,
    summary       TEXT NOT NULL,
    detail        JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Not explicitly requested, but every findings query and cascade delete goes
-- through incident_id, and Postgres doesn't index foreign keys automatically.
CREATE INDEX IF NOT EXISTS idx_findings_incident_id
    ON findings (incident_id);
