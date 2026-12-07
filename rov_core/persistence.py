"""Camada de persistência (SQLite local + contrato para Supabase/PostgreSQL) e Logger de Funil."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal, Protocol

from rov_core.phone import normalize_phone

FunnelStatus = Literal[
    "NOVO",
    "EM_ATENDIMENTO",
    "QUALIFICADO",
    "AGUARDANDO_HORARIO",
    "AGUARDANDO_CONFIRMACAO",
    "CONVERTIDO",
    "TRANSBORDO_HUMANO",
    "PERDIDO_INATIVIDADE",
    "OPT_OUT",
    "DESCARTADO_SPAM",
]

IntentLevel = Literal["ALTO", "MEDIO", "BAIXO", "BRINCALHAO_SPAM"]


def utc_now_iso(now: datetime | None = None) -> str:
    dt = now or datetime.now(UTC)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC).isoformat()


def parse_iso_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    normalized = value.replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt


def is_media_cache_fresh(
    cache_row: dict[str, Any] | None,
    now_utc: datetime,
    ttl_days: int = 29,
) -> bool:
    if not cache_row or not cache_row.get("meta_media_id"):
        return False
    cached_at = parse_iso_datetime(str(cache_row.get("cached_at") or ""))
    if cached_at is None:
        return True
    now_norm = now_utc if now_utc.tzinfo else now_utc.replace(tzinfo=UTC)
    return (now_norm.astimezone(UTC) - cached_at.astimezone(UTC)) < timedelta(days=ttl_days)


@dataclass(slots=True)
class LeadRecord:
    phone: str
    name: str | None = None
    status_funil: FunnelStatus = "NOVO"
    ultima_interacao: str = ""
    nivel_intencao: IntentLevel = "MEDIO"
    etapa_followup: int = 0
    handoff_realizado: bool = False
    human_takeover: bool = False
    opt_out: bool = False
    opt_out_at: str | None = None
    last_inbound_at: str | None = None
    last_outbound_at: str | None = None
    last_followup_at: str | None = None
    is_existing_customer: bool = False
    has_consent: bool = False
    typical_order_days: list[int] = field(default_factory=list)
    order_history: list[dict[str, Any]] = field(default_factory=list)
    last_order_at: str | None = None
    context_summary: str = ""
    draft_state: dict[str, Any] = field(default_factory=dict)
    objections: list[str] = field(default_factory=list)
    interested_products: list[str] = field(default_factory=list)
    urgency: str = "MEDIA"
    lead_source: str | None = None
    created_at: str = ""
    updated_at: str = ""


@dataclass(slots=True)
class ConversationMessage:
    id: str
    phone: str
    role: Literal["CUSTOMER", "AI", "HUMAN_OPERATOR", "SYSTEM"]
    text: str
    timestamp: str
    message_type: str = "text"
    summarized: bool = False
    token_estimate: int = 0


@dataclass(slots=True)
class FollowUpJob:
    id: str
    phone: str
    stage: int  # 1 = janela 24h | 2 = janela 36-48h template
    scheduled_for: str
    status: Literal["PENDING", "SENT", "CANCELLED", "BLOCKED", "FAILED"] = "PENDING"
    block_reason: str | None = None
    payload: dict[str, Any] = field(default_factory=dict)
    created_at: str = ""
    executed_at: str | None = None


@dataclass(slots=True)
class FunnelEvent:
    id: str
    phone: str
    from_status: str | None
    to_status: str
    event_name: str
    nivel_intencao: str
    metadata: dict[str, Any] = field(default_factory=dict)
    created_at: str = ""


class StorageBackend(Protocol):
    """Contrato abstrato de persistência para suportar SQLite local ou Supabase/PostgreSQL."""

    def get_lead(self, raw_phone: str) -> LeadRecord | None: ...
    def get_or_create_lead(
        self, raw_phone: str, name: str | None = None, now: datetime | None = None
    ) -> LeadRecord: ...
    def save_lead(self, lead: LeadRecord) -> LeadRecord: ...
    def list_leads(self) -> list[LeadRecord]: ...
    def append_message(self, msg: ConversationMessage) -> None: ...
    def get_messages(
        self, raw_phone: str, *, include_summarized: bool = True, limit: int | None = None
    ) -> list[ConversationMessage]: ...
    def mark_messages_summarized(self, message_ids: list[str]) -> None: ...
    def record_funnel_event(self, event: FunnelEvent) -> None: ...
    def get_funnel_events(self, raw_phone: str | None = None) -> list[FunnelEvent]: ...
    def is_webhook_processed(self, message_id: str) -> bool: ...
    def mark_webhook_processed(self, message_id: str, raw_phone: str, now_iso: str) -> None: ...


class SQLiteStorage:
    """Persistência transacional em SQLite com suporte a modo :memory: ou arquivo em disco."""

    def __init__(self, db_path: str | Path = ":memory:") -> None:
        self.db_path = str(db_path)
        self._lock = threading.RLock()
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        if self.db_path != ":memory:":
            self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA foreign_keys=ON;")
        self._init_schema()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock, self._conn:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS leads (
                    phone TEXT PRIMARY KEY,
                    name TEXT,
                    status_funil TEXT NOT NULL DEFAULT 'NOVO',
                    ultima_interacao TEXT NOT NULL,
                    nivel_intencao TEXT NOT NULL DEFAULT 'MEDIO',
                    etapa_followup INTEGER NOT NULL DEFAULT 0,
                    handoff_realizado INTEGER NOT NULL DEFAULT 0,
                    human_takeover INTEGER NOT NULL DEFAULT 0,
                    opt_out INTEGER NOT NULL DEFAULT 0,
                    opt_out_at TEXT,
                    last_inbound_at TEXT,
                    last_outbound_at TEXT,
                    last_followup_at TEXT,
                    is_existing_customer INTEGER NOT NULL DEFAULT 0,
                    has_consent INTEGER NOT NULL DEFAULT 0,
                    typical_order_days TEXT NOT NULL DEFAULT '[]',
                    order_history_json TEXT NOT NULL DEFAULT '[]',
                    last_order_at TEXT,
                    context_summary TEXT NOT NULL DEFAULT '',
                    draft_state_json TEXT NOT NULL DEFAULT '{}',
                    objections_json TEXT NOT NULL DEFAULT '[]',
                    interested_products_json TEXT NOT NULL DEFAULT '[]',
                    urgency TEXT NOT NULL DEFAULT 'MEDIA',
                    lead_source TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_leads_status_funil ON leads (status_funil);
                CREATE INDEX IF NOT EXISTS idx_leads_intencao ON leads (nivel_intencao);

                CREATE TABLE IF NOT EXISTS conversation_messages (
                    id TEXT PRIMARY KEY,
                    phone TEXT NOT NULL,
                    role TEXT NOT NULL,
                    text TEXT NOT NULL,
                    message_type TEXT NOT NULL DEFAULT 'text',
                    timestamp TEXT NOT NULL,
                    summarized INTEGER NOT NULL DEFAULT 0,
                    token_estimate INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY (phone) REFERENCES leads(phone) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_conv_messages_phone_ts
                    ON conversation_messages (phone, timestamp);

                CREATE TABLE IF NOT EXISTS funnel_events (
                    id TEXT PRIMARY KEY,
                    phone TEXT NOT NULL,
                    from_status TEXT,
                    to_status TEXT NOT NULL,
                    event_name TEXT NOT NULL,
                    nivel_intencao TEXT NOT NULL,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (phone) REFERENCES leads(phone) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_funnel_events_phone ON funnel_events (phone, created_at);

                CREATE TABLE IF NOT EXISTS followup_jobs (
                    id TEXT PRIMARY KEY,
                    phone TEXT NOT NULL,
                    stage INTEGER NOT NULL CHECK (stage IN (1, 2)),
                    scheduled_for TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'PENDING',
                    block_reason TEXT,
                    payload_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    executed_at TEXT,
                    FOREIGN KEY (phone) REFERENCES leads(phone) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_followup_due
                    ON followup_jobs (status, scheduled_for);

                CREATE TABLE IF NOT EXISTS handoff_logs (
                    id TEXT PRIMARY KEY,
                    phone TEXT NOT NULL,
                    customer_name TEXT,
                    reason TEXT NOT NULL,
                    secondary_reasons_json TEXT NOT NULL DEFAULT '[]',
                    triggered_by TEXT NOT NULL,
                    sentiment_score REAL NOT NULL DEFAULT 0.0,
                    summary TEXT NOT NULL,
                    executive_summary_json TEXT NOT NULL DEFAULT '{}',
                    vcard_payload TEXT NOT NULL DEFAULT '',
                    vendor_phone TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    resolved_at TEXT,
                    FOREIGN KEY (phone) REFERENCES leads(phone) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS coexistence_states (
                    phone TEXT PRIMARY KEY,
                    mode TEXT NOT NULL DEFAULT 'AI_ACTIVE',
                    paused_at TEXT,
                    paused_by TEXT,
                    handoff_id TEXT,
                    handoff_reason TEXT,
                    last_echo_message_id TEXT,
                    last_human_echo_at TEXT,
                    auto_resume_at TEXT,
                    resumed_at TEXT,
                    resumed_by TEXT
                );

                CREATE TABLE IF NOT EXISTS outbound_rate_limits (
                    id TEXT PRIMARY KEY,
                    phone TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    sent_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_rate_limit_phone_time
                    ON outbound_rate_limits (phone, sent_at);

                CREATE TABLE IF NOT EXISTS processed_webhooks (
                    message_id TEXT PRIMARY KEY,
                    phone TEXT NOT NULL,
                    processed_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS media_cache (
                    asset_key TEXT PRIMARY KEY,
                    image_url TEXT NOT NULL,
                    meta_media_id TEXT,
                    mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
                    view_once INTEGER NOT NULL DEFAULT 1,
                    cached_at TEXT NOT NULL,
                    reuse_count INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS governance_alerts (
                    id TEXT PRIMARY KEY,
                    recipient TEXT NOT NULL,
                    category TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS governance_suggestions (
                    id TEXT PRIMARY KEY,
                    category TEXT NOT NULL,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL,
                    proposed_by TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
                    proposed_patch_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    reviewed_by TEXT,
                    reviewed_at TEXT,
                    rejection_reason TEXT,
                    applied_at TEXT
                );

                CREATE TABLE IF NOT EXISTS blocked_templates (
                    template_name TEXT PRIMARY KEY,
                    reason TEXT NOT NULL,
                    blocked_at TEXT NOT NULL
                );
                """
            )

    @staticmethod
    def _row_to_lead(row: sqlite3.Row) -> LeadRecord:
        return LeadRecord(
            phone=row["phone"],
            name=row["name"],
            status_funil=row["status_funil"],
            ultima_interacao=row["ultima_interacao"],
            nivel_intencao=row["nivel_intencao"],
            etapa_followup=int(row["etapa_followup"]),
            handoff_realizado=bool(row["handoff_realizado"]),
            human_takeover=bool(row["human_takeover"]),
            opt_out=bool(row["opt_out"]),
            opt_out_at=row["opt_out_at"],
            last_inbound_at=row["last_inbound_at"],
            last_outbound_at=row["last_outbound_at"],
            last_followup_at=row["last_followup_at"],
            is_existing_customer=bool(row["is_existing_customer"]),
            has_consent=bool(row["has_consent"]),
            typical_order_days=json.loads(row["typical_order_days"]),
            order_history=json.loads(row["order_history_json"]),
            last_order_at=row["last_order_at"],
            context_summary=row["context_summary"],
            draft_state=json.loads(row["draft_state_json"]),
            objections=json.loads(row["objections_json"]),
            interested_products=json.loads(row["interested_products_json"]),
            urgency=row["urgency"],
            lead_source=row["lead_source"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def get_lead(self, raw_phone: str) -> LeadRecord | None:
        phone = normalize_phone(raw_phone)
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM leads WHERE phone = ?", (phone,)
            ).fetchone()
            return self._row_to_lead(row) if row else None

    def get_or_create_lead(
        self,
        raw_phone: str,
        name: str | None = None,
        now: datetime | None = None,
        lead_source: str | None = None,
    ) -> LeadRecord:
        phone = normalize_phone(raw_phone)
        now_iso = utc_now_iso(now)
        with self._lock, self._conn:
            row = self._conn.execute(
                "SELECT * FROM leads WHERE phone = ?", (phone,)
            ).fetchone()
            if row:
                lead = self._row_to_lead(row)
                changed = False
                if name and not lead.name:
                    lead.name = name
                    changed = True
                if lead_source and not lead.lead_source:
                    lead.lead_source = lead_source
                    changed = True
                if changed:
                    lead.updated_at = now_iso
                    self.save_lead(lead)
                return lead

            lead = LeadRecord(
                phone=phone,
                name=name,
                status_funil="NOVO",
                ultima_interacao=now_iso,
                nivel_intencao="MEDIO",
                etapa_followup=0,
                handoff_realizado=False,
                human_takeover=False,
                opt_out=False,
                lead_source=lead_source,
                created_at=now_iso,
                updated_at=now_iso,
            )
            self.save_lead(lead)
            return lead

    def save_lead(self, lead: LeadRecord) -> LeadRecord:
        phone = normalize_phone(lead.phone)
        lead.phone = phone
        if not lead.created_at:
            lead.created_at = utc_now_iso()
        if not lead.ultima_interacao:
            lead.ultima_interacao = lead.created_at
        lead.updated_at = lead.updated_at or utc_now_iso()

        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO leads (
                    phone, name, status_funil, ultima_interacao, nivel_intencao,
                    etapa_followup, handoff_realizado, human_takeover, opt_out, opt_out_at,
                    last_inbound_at, last_outbound_at, last_followup_at,
                    is_existing_customer, has_consent, typical_order_days, order_history_json,
                    last_order_at, context_summary, draft_state_json, objections_json,
                    interested_products_json, urgency, lead_source, created_at, updated_at
                ) VALUES (
                    ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?,
                    ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?, ?, ?
                )
                ON CONFLICT(phone) DO UPDATE SET
                    name = excluded.name,
                    status_funil = excluded.status_funil,
                    ultima_interacao = excluded.ultima_interacao,
                    nivel_intencao = excluded.nivel_intencao,
                    etapa_followup = excluded.etapa_followup,
                    handoff_realizado = excluded.handoff_realizado,
                    human_takeover = excluded.human_takeover,
                    opt_out = excluded.opt_out,
                    opt_out_at = excluded.opt_out_at,
                    last_inbound_at = excluded.last_inbound_at,
                    last_outbound_at = excluded.last_outbound_at,
                    last_followup_at = excluded.last_followup_at,
                    is_existing_customer = excluded.is_existing_customer,
                    has_consent = excluded.has_consent,
                    typical_order_days = excluded.typical_order_days,
                    order_history_json = excluded.order_history_json,
                    last_order_at = excluded.last_order_at,
                    context_summary = excluded.context_summary,
                    draft_state_json = excluded.draft_state_json,
                    objections_json = excluded.objections_json,
                    interested_products_json = excluded.interested_products_json,
                    urgency = excluded.urgency,
                    lead_source = excluded.lead_source,
                    updated_at = excluded.updated_at
                """,
                (
                    lead.phone,
                    lead.name,
                    lead.status_funil,
                    lead.ultima_interacao,
                    lead.nivel_intencao,
                    int(lead.etapa_followup),
                    int(lead.handoff_realizado),
                    int(lead.human_takeover),
                    int(lead.opt_out),
                    lead.opt_out_at,
                    lead.last_inbound_at,
                    lead.last_outbound_at,
                    lead.last_followup_at,
                    int(lead.is_existing_customer),
                    int(lead.has_consent),
                    json.dumps(lead.typical_order_days),
                    json.dumps(lead.order_history, ensure_ascii=False),
                    lead.last_order_at,
                    lead.context_summary,
                    json.dumps(lead.draft_state, ensure_ascii=False),
                    json.dumps(lead.objections, ensure_ascii=False),
                    json.dumps(lead.interested_products, ensure_ascii=False),
                    lead.urgency,
                    lead.lead_source,
                    lead.created_at,
                    lead.updated_at,
                ),
            )
        return lead

    def list_leads(self) -> list[LeadRecord]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM leads ORDER BY ultima_interacao DESC"
            ).fetchall()
            return [self._row_to_lead(r) for r in rows]

    def append_message(self, msg: ConversationMessage) -> None:
        phone = normalize_phone(msg.phone)
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT OR IGNORE INTO conversation_messages (
                    id, phone, role, text, message_type, timestamp, summarized, token_estimate
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    msg.id,
                    phone,
                    msg.role,
                    msg.text,
                    msg.message_type,
                    msg.timestamp,
                    int(msg.summarized),
                    msg.token_estimate,
                ),
            )

    def get_messages(
        self,
        raw_phone: str,
        *,
        include_summarized: bool = True,
        limit: int | None = None,
    ) -> list[ConversationMessage]:
        phone = normalize_phone(raw_phone)
        query = "SELECT * FROM conversation_messages WHERE phone = ?"
        params: list[Any] = [phone]
        if not include_summarized:
            query += " AND summarized = 0"
        query += " ORDER BY timestamp ASC, rowid ASC"
        if limit is not None:
            query = f"SELECT * FROM ({query}) ORDER BY timestamp DESC LIMIT ?"
            params.append(limit)
        with self._lock:
            rows = self._conn.execute(query, tuple(params)).fetchall()
        msgs = [
            ConversationMessage(
                id=r["id"],
                phone=r["phone"],
                role=r["role"],
                text=r["text"],
                message_type=r["message_type"],
                timestamp=r["timestamp"],
                summarized=bool(r["summarized"]),
                token_estimate=int(r["token_estimate"]),
            )
            for r in rows
        ]
        if limit is not None:
            msgs.reverse()
        return msgs

    def mark_messages_summarized(self, message_ids: list[str]) -> None:
        if not message_ids:
            return
        placeholders = ",".join("?" for _ in message_ids)
        with self._lock, self._conn:
            self._conn.execute(
                f"UPDATE conversation_messages SET summarized = 1 WHERE id IN ({placeholders})",
                tuple(message_ids),
            )

    def record_funnel_event(self, event: FunnelEvent) -> None:
        phone = normalize_phone(event.phone)
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO funnel_events (
                    id, phone, from_status, to_status, event_name, nivel_intencao, metadata_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event.id,
                    phone,
                    event.from_status,
                    event.to_status,
                    event.event_name,
                    event.nivel_intencao,
                    json.dumps(event.metadata, ensure_ascii=False),
                    event.created_at or utc_now_iso(),
                ),
            )

    def get_funnel_events(self, raw_phone: str | None = None) -> list[FunnelEvent]:
        with self._lock:
            if raw_phone is not None:
                phone = normalize_phone(raw_phone)
                rows = self._conn.execute(
                    "SELECT * FROM funnel_events WHERE phone = ? ORDER BY created_at ASC, rowid ASC",
                    (phone,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM funnel_events ORDER BY created_at ASC, rowid ASC"
                ).fetchall()
        return [
            FunnelEvent(
                id=r["id"],
                phone=r["phone"],
                from_status=r["from_status"],
                to_status=r["to_status"],
                event_name=r["event_name"],
                nivel_intencao=r["nivel_intencao"],
                metadata=json.loads(r["metadata_json"]),
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def is_webhook_processed(self, message_id: str) -> bool:
        with self._lock:
            row = self._conn.execute(
                "SELECT 1 FROM processed_webhooks WHERE message_id = ?", (message_id,)
            ).fetchone()
            return row is not None

    def mark_webhook_processed(self, message_id: str, raw_phone: str, now_iso: str) -> None:
        phone = normalize_phone(raw_phone)
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT OR IGNORE INTO processed_webhooks (message_id, phone, processed_at) VALUES (?, ?, ?)",
                (message_id, phone, now_iso),
            )

    # ---- Follow-up Jobs ----
    def create_followup_job(self, job: FollowUpJob) -> FollowUpJob:
        phone = normalize_phone(job.phone)
        job.phone = phone
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO followup_jobs (
                    id, phone, stage, scheduled_for, status, block_reason, payload_json, created_at, executed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    job.id,
                    phone,
                    job.stage,
                    job.scheduled_for,
                    job.status,
                    job.block_reason,
                    json.dumps(job.payload, ensure_ascii=False),
                    job.created_at or utc_now_iso(),
                    job.executed_at,
                ),
            )
        return job

    def cancel_pending_followups(self, raw_phone: str, reason: str, now_iso: str) -> int:
        phone = normalize_phone(raw_phone)
        with self._lock, self._conn:
            cur = self._conn.execute(
                """
                UPDATE followup_jobs
                   SET status = 'CANCELLED',
                       block_reason = ?,
                       executed_at = ?
                 WHERE phone = ? AND status = 'PENDING'
                """,
                (reason, now_iso, phone),
            )
            return cur.rowcount

    def list_due_followup_jobs(self, now: datetime) -> list[FollowUpJob]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM followup_jobs WHERE status = 'PENDING' ORDER BY scheduled_for ASC"
            ).fetchall()
        due: list[FollowUpJob] = []
        now_utc = now if now.tzinfo else now.replace(tzinfo=UTC)
        now_utc = now_utc.astimezone(UTC)
        for r in rows:
            sched_dt = parse_iso_datetime(r["scheduled_for"])
            if sched_dt and sched_dt <= now_utc:
                due.append(
                    FollowUpJob(
                        id=r["id"],
                        phone=r["phone"],
                        stage=int(r["stage"]),
                        scheduled_for=r["scheduled_for"],
                        status=r["status"],
                        block_reason=r["block_reason"],
                        payload=json.loads(r["payload_json"]),
                        created_at=r["created_at"],
                        executed_at=r["executed_at"],
                    )
                )
        return due

    def list_followup_jobs(self, raw_phone: str | None = None) -> list[FollowUpJob]:
        with self._lock:
            if raw_phone is not None:
                phone = normalize_phone(raw_phone)
                rows = self._conn.execute(
                    "SELECT * FROM followup_jobs WHERE phone = ? ORDER BY stage ASC, created_at ASC",
                    (phone,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM followup_jobs ORDER BY scheduled_for ASC"
                ).fetchall()
        return [
            FollowUpJob(
                id=r["id"],
                phone=r["phone"],
                stage=int(r["stage"]),
                scheduled_for=r["scheduled_for"],
                status=r["status"],
                block_reason=r["block_reason"],
                payload=json.loads(r["payload_json"]),
                created_at=r["created_at"],
                executed_at=r["executed_at"],
            )
            for r in rows
        ]

    def update_followup_job(
        self,
        job_id: str,
        status: Literal["PENDING", "SENT", "CANCELLED", "BLOCKED", "FAILED"],
        executed_at: str,
        block_reason: str | None = None,
    ) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                """
                UPDATE followup_jobs
                   SET status = ?, block_reason = ?, executed_at = ?
                 WHERE id = ?
                """,
                (status, block_reason, executed_at, job_id),
            )

    # ---- Handoffs ----
    def insert_handoff_log(
        self,
        *,
        handoff_id: str,
        phone: str,
        customer_name: str | None,
        reason: str,
        secondary_reasons: list[str],
        triggered_by: str,
        sentiment_score: float,
        summary: str,
        executive_summary: dict[str, Any],
        vcard_payload: str,
        vendor_phone: str,
        created_at: str,
    ) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO handoff_logs (
                    id, phone, customer_name, reason, secondary_reasons_json,
                    triggered_by, sentiment_score, summary, executive_summary_json,
                    vcard_payload, vendor_phone, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    handoff_id,
                    normalize_phone(phone),
                    customer_name,
                    reason,
                    json.dumps(secondary_reasons),
                    triggered_by,
                    sentiment_score,
                    summary,
                    json.dumps(executive_summary, ensure_ascii=False),
                    vcard_payload,
                    vendor_phone,
                    created_at,
                ),
            )

    def list_handoff_logs(self, raw_phone: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if raw_phone is not None:
                rows = self._conn.execute(
                    "SELECT * FROM handoff_logs WHERE phone = ? ORDER BY created_at ASC",
                    (normalize_phone(raw_phone),),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM handoff_logs ORDER BY created_at ASC"
                ).fetchall()
        return [
            {
                "id": r["id"],
                "phone": r["phone"],
                "customer_name": r["customer_name"],
                "reason": r["reason"],
                "secondary_reasons": json.loads(r["secondary_reasons_json"]),
                "triggered_by": r["triggered_by"],
                "sentiment_score": r["sentiment_score"],
                "summary": r["summary"],
                "executive_summary": json.loads(r["executive_summary_json"]),
                "vcard_payload": r["vcard_payload"],
                "vendor_phone": r["vendor_phone"],
                "created_at": r["created_at"],
                "resolved_at": r["resolved_at"],
            }
            for r in rows
        ]

    # ---- Coexistence ----
    def get_coexistence_row(self, raw_phone: str) -> dict[str, Any] | None:
        phone = normalize_phone(raw_phone)
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM coexistence_states WHERE phone = ?", (phone,)
            ).fetchone()
            return dict(row) if row else None

    def upsert_coexistence_row(self, state: dict[str, Any]) -> None:
        phone = normalize_phone(state["phone"])
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO coexistence_states (
                    phone, mode, paused_at, paused_by, handoff_id, handoff_reason,
                    last_echo_message_id, last_human_echo_at, auto_resume_at, resumed_at, resumed_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(phone) DO UPDATE SET
                    mode = excluded.mode,
                    paused_at = excluded.paused_at,
                    paused_by = excluded.paused_by,
                    handoff_id = excluded.handoff_id,
                    handoff_reason = excluded.handoff_reason,
                    last_echo_message_id = excluded.last_echo_message_id,
                    last_human_echo_at = excluded.last_human_echo_at,
                    auto_resume_at = excluded.auto_resume_at,
                    resumed_at = excluded.resumed_at,
                    resumed_by = excluded.resumed_by
                """,
                (
                    phone,
                    state["mode"],
                    state.get("paused_at"),
                    state.get("paused_by"),
                    state.get("handoff_id"),
                    state.get("handoff_reason"),
                    state.get("last_echo_message_id"),
                    state.get("last_human_echo_at"),
                    state.get("auto_resume_at"),
                    state.get("resumed_at"),
                    state.get("resumed_by"),
                ),
            )

    def list_paused_coexistence(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM coexistence_states WHERE mode != 'AI_ACTIVE'"
            ).fetchall()
            return [dict(r) for r in rows]

    # ---- Rate Limits ----
    def record_outbound_dispatch(self, raw_phone: str, kind: str, sent_at_iso: str) -> None:
        phone = normalize_phone(raw_phone)
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT INTO outbound_rate_limits (id, phone, kind, sent_at) VALUES (?, ?, ?, ?)",
                (f"rl-{uuid.uuid4().hex[:12]}", phone, kind, sent_at_iso),
            )

    def list_outbound_dispatches(self, raw_phone: str) -> list[dict[str, str]]:
        phone = normalize_phone(raw_phone)
        with self._lock:
            rows = self._conn.execute(
                "SELECT kind, sent_at FROM outbound_rate_limits WHERE phone = ? ORDER BY sent_at ASC",
                (phone,),
            ).fetchall()
            return [{"kind": r["kind"], "sent_at": r["sent_at"]} for r in rows]

    # ---- Media Cache ----
    def upsert_media_cache(
        self,
        *,
        asset_key: str,
        image_url: str,
        meta_media_id: str | None,
        mime_type: str,
        view_once: bool,
        now_iso: str,
    ) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO media_cache (asset_key, image_url, meta_media_id, mime_type, view_once, cached_at, reuse_count)
                VALUES (?, ?, ?, ?, ?, ?, 0)
                ON CONFLICT(asset_key) DO UPDATE SET
                    image_url = excluded.image_url,
                    meta_media_id = COALESCE(excluded.meta_media_id, media_cache.meta_media_id),
                    mime_type = excluded.mime_type,
                    view_once = excluded.view_once,
                    cached_at = CASE
                        WHEN excluded.meta_media_id IS NOT NULL
                             AND (media_cache.meta_media_id IS NULL OR media_cache.meta_media_id != excluded.meta_media_id)
                        THEN excluded.cached_at
                        ELSE media_cache.cached_at
                    END
                """,
                (asset_key, image_url, meta_media_id, mime_type, int(view_once), now_iso),
            )

    def get_media_cache(self, asset_key: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM media_cache WHERE asset_key = ?", (asset_key,)
            ).fetchone()
            return dict(row) if row else None

    def increment_media_reuse(
        self,
        asset_key: str,
        meta_media_id: str | None = None,
        now_iso: str | None = None,
    ) -> None:
        with self._lock, self._conn:
            if meta_media_id:
                if now_iso:
                    self._conn.execute(
                        """
                        UPDATE media_cache
                           SET reuse_count = reuse_count + 1,
                               meta_media_id = ?,
                               cached_at = ?
                         WHERE asset_key = ?
                        """,
                        (meta_media_id, now_iso, asset_key),
                    )
                else:
                    self._conn.execute(
                        "UPDATE media_cache SET reuse_count = reuse_count + 1, meta_media_id = ? WHERE asset_key = ?",
                        (meta_media_id, asset_key),
                    )
            else:
                self._conn.execute(
                    "UPDATE media_cache SET reuse_count = reuse_count + 1 WHERE asset_key = ?",
                    (asset_key,),
                )

    def invalidate_media_cache_id(self, asset_key: str) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                "UPDATE media_cache SET meta_media_id = NULL WHERE asset_key = ?",
                (asset_key,),
            )

    # ---- Blocked Templates (Meta error 132015) ----
    def block_template(self, template_name: str, reason: str, now_iso: str) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO blocked_templates (template_name, reason, blocked_at)
                VALUES (?, ?, ?)
                ON CONFLICT(template_name) DO UPDATE SET
                    reason = excluded.reason,
                    blocked_at = excluded.blocked_at
                """,
                (template_name, reason, now_iso),
            )

    def unblock_template(self, template_name: str) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                "DELETE FROM blocked_templates WHERE template_name = ?",
                (template_name,),
            )

    def is_template_blocked(self, template_name: str) -> bool:
        with self._lock:
            row = self._conn.execute(
                "SELECT 1 FROM blocked_templates WHERE template_name = ?",
                (template_name,),
            ).fetchone()
            return row is not None

    def list_blocked_templates(self) -> list[dict[str, str]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT template_name, reason, blocked_at FROM blocked_templates ORDER BY blocked_at ASC"
            ).fetchall()
            return [
                {
                    "template_name": str(r["template_name"]),
                    "reason": str(r["reason"]),
                    "blocked_at": str(r["blocked_at"]),
                }
                for r in rows
            ]

    # ---- Governance ----
    def add_alert(
        self,
        *,
        alert_id: str,
        recipient: str,
        category: str,
        severity: str,
        title: str,
        body: str,
        metadata: dict[str, Any],
        created_at: str,
    ) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO governance_alerts (id, recipient, category, severity, title, body, metadata_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    alert_id,
                    recipient,
                    category,
                    severity,
                    title,
                    body,
                    json.dumps(metadata, ensure_ascii=False),
                    created_at,
                ),
            )

    def list_alerts(self, recipient: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if recipient:
                rows = self._conn.execute(
                    "SELECT * FROM governance_alerts WHERE recipient = ? ORDER BY created_at ASC",
                    (recipient,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM governance_alerts ORDER BY created_at ASC"
                ).fetchall()
        return [
            {
                "id": r["id"],
                "recipient": r["recipient"],
                "category": r["category"],
                "severity": r["severity"],
                "title": r["title"],
                "body": r["body"],
                "metadata": json.loads(r["metadata_json"]),
                "created_at": r["created_at"],
            }
            for r in rows
        ]

    def create_suggestion(self, data: dict[str, Any]) -> dict[str, Any]:
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO governance_suggestions (
                    id, category, title, description, proposed_by, status, proposed_patch_json, created_at
                ) VALUES (?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?)
                """,
                (
                    data["id"],
                    data["category"],
                    data["title"],
                    data["description"],
                    data["proposed_by"],
                    json.dumps(data["proposed_patch"], ensure_ascii=False),
                    data["created_at"],
                ),
            )
        return self.get_suggestion(data["id"])  # type: ignore[return-value]

    def get_suggestion(self, suggestion_id: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._conn.execute(
                "SELECT * FROM governance_suggestions WHERE id = ?", (suggestion_id,)
            ).fetchone()
            if not r:
                return None
            return {
                "id": r["id"],
                "category": r["category"],
                "title": r["title"],
                "description": r["description"],
                "proposed_by": r["proposed_by"],
                "status": r["status"],
                "proposed_patch": json.loads(r["proposed_patch_json"]),
                "created_at": r["created_at"],
                "reviewed_by": r["reviewed_by"],
                "reviewed_at": r["reviewed_at"],
                "rejection_reason": r["rejection_reason"],
                "applied_at": r["applied_at"],
            }

    def update_suggestion(self, item: dict[str, Any]) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                """
                UPDATE governance_suggestions
                   SET status = ?,
                       reviewed_by = ?,
                       reviewed_at = ?,
                       rejection_reason = ?,
                       applied_at = ?
                 WHERE id = ?
                """,
                (
                    item["status"],
                    item.get("reviewed_by"),
                    item.get("reviewed_at"),
                    item.get("rejection_reason"),
                    item.get("applied_at"),
                    item["id"],
                ),
            )

    def list_suggestions(self, status: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if status:
                rows = self._conn.execute(
                    "SELECT * FROM governance_suggestions WHERE status = ? ORDER BY created_at ASC",
                    (status,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM governance_suggestions ORDER BY created_at ASC"
                ).fetchall()
        return [
            {
                "id": r["id"],
                "category": r["category"],
                "title": r["title"],
                "description": r["description"],
                "proposed_by": r["proposed_by"],
                "status": r["status"],
                "proposed_patch": json.loads(r["proposed_patch_json"]),
                "created_at": r["created_at"],
                "reviewed_by": r["reviewed_by"],
                "reviewed_at": r["reviewed_at"],
                "rejection_reason": r["rejection_reason"],
                "applied_at": r["applied_at"],
            }
            for r in rows
        ]


class FunnelLogger:
    """Rastreia transições de funil, intenção e engajamento pós-atendimento no banco."""

    def __init__(self, storage: SQLiteStorage) -> None:
        self.storage = storage

    def transition(
        self,
        lead: LeadRecord,
        *,
        to_status: FunnelStatus,
        event_name: str,
        nivel_intencao: IntentLevel | None = None,
        metadata: dict[str, Any] | None = None,
        now: datetime | None = None,
    ) -> LeadRecord:
        now_iso = utc_now_iso(now)
        previous_status = lead.status_funil
        lead.status_funil = to_status
        if nivel_intencao is not None:
            lead.nivel_intencao = nivel_intencao
        lead.ultima_interacao = now_iso
        lead.updated_at = now_iso
        self.storage.save_lead(lead)

        if previous_status != to_status or event_name:
            self.storage.record_funnel_event(
                FunnelEvent(
                    id=f"fevt-{uuid.uuid4().hex[:12]}",
                    phone=lead.phone,
                    from_status=previous_status,
                    to_status=to_status,
                    event_name=event_name,
                    nivel_intencao=lead.nivel_intencao,
                    metadata=metadata or {},
                    created_at=now_iso,
                )
            )
        return lead

    def funnel_breakdown(self) -> dict[str, int]:
        counts: dict[str, int] = {
            "NOVO": 0,
            "EM_ATENDIMENTO": 0,
            "QUALIFICADO": 0,
            "AGUARDANDO_HORARIO": 0,
            "AGUARDANDO_CONFIRMACAO": 0,
            "CONVERTIDO": 0,
            "TRANSBORDO_HUMANO": 0,
            "PERDIDO_INATIVIDADE": 0,
            "OPT_OUT": 0,
            "DESCARTADO_SPAM": 0,
        }
        for lead in self.storage.list_leads():
            counts[lead.status_funil] = counts.get(lead.status_funil, 0) + 1
        return counts
