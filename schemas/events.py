"""Pydantic models mirroring services/api_gateway/db/schema.sql.

`event_type`, `severity`, and `status` use Literal because CLAUDE.md defines
them as closed sets. `incident_type` and `resource_kind` stay as plain str —
CLAUDE.md's own issue list ("CrashLoopBackOff, OOMKilled, Pending, ... etc.")
is explicitly open-ended, so constraining them here would reject valid,
not-yet-enumerated incident types.
"""

from datetime import datetime, timezone
from typing import Any, Literal, Optional
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

EventType = Literal["ADDED", "MODIFIED", "DELETED"]
Severity = Literal["critical", "warning", "info"]
IncidentStatus = Literal["open", "investigating", "resolved"]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ClusterEvent(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(default_factory=uuid4)
    cluster_id: str = "local"
    event_type: EventType
    resource_kind: str
    resource_name: str
    resource_namespace: Optional[str] = None
    resource_status: Optional[dict[str, Any]] = None
    raw_object: dict[str, Any]
    timestamp: datetime
    created_at: datetime = Field(default_factory=_utcnow)


class Incident(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(default_factory=uuid4)
    cluster_id: str = "local"
    incident_type: str
    severity: Severity
    resource_kind: str
    resource_name: str
    resource_namespace: Optional[str] = None
    status: IncidentStatus = "open"
    title: str
    evidence: list[dict[str, Any]] = Field(default_factory=list)
    detected_at: datetime
    resolved_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=_utcnow)


class Finding(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(default_factory=uuid4)
    incident_id: UUID
    agent_name: str
    finding_type: str
    summary: str
    detail: Optional[dict[str, Any]] = None
    created_at: datetime = Field(default_factory=_utcnow)
