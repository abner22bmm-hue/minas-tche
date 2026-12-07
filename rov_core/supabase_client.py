"""Adaptador para Supabase PostgREST (stdlib urllib) + espelho transacional sobre SQLite."""

from __future__ import annotations

import http.client
import json
import logging
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import asdict
from pathlib import Path
from typing import Any, Literal

from rov_core.persistence import FollowUpJob, FunnelEvent, LeadRecord, SQLiteStorage
from rov_core.phone import normalize_phone

logger = logging.getLogger(__name__)


class SupabaseError(RuntimeError):
    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.retryable = retryable


class SupabaseLeadMirror:
    """Cliente PostgREST oficial para espelhamento de leads, funil, follow-ups e handoffs no Supabase."""

    def __init__(
        self,
        *,
        url: str,
        service_role_key: str,
        timeout_seconds: float = 5.0,
        max_retries: int = 2,
        backoff_base_seconds: float = 0.2,
    ) -> None:
        cleaned_url = (url or "").strip().rstrip("/")
        cleaned_key = (service_role_key or "").strip()
        if not re.match(r"^https?://\S+$", cleaned_url) or "[PREENCHER" in cleaned_url:
            raise SupabaseError("SUPABASE_URL inválido ou com placeholder.", retryable=False)
        if not cleaned_key or "[PREENCHER" in cleaned_key:
            raise SupabaseError("SUPABASE_SERVICE_ROLE_KEY inválido ou ausente.", retryable=False)

        self.base_url = cleaned_url
        self.api_key = cleaned_key
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.backoff_base_seconds = backoff_base_seconds

    def _request(self, method: str, path: str, payload: Any = None) -> Any:
        headers = {
            "apikey": self.api_key,
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=representation",
        }
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
        url = f"{self.base_url}/rest/v1/{path.lstrip('/')}"

        attempts = 0
        last_err: SupabaseError | None = None
        while attempts <= self.max_retries:
            attempts += 1
            req = urllib.request.Request(url, data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:
                    raw = resp.read().decode("utf-8")
                    return json.loads(raw) if raw else None
            except urllib.error.HTTPError as exc:
                raw_err = exc.read().decode("utf-8", errors="ignore")
                retryable = exc.code == 429 or exc.code >= 500
                last_err = SupabaseError(
                    f"Supabase PostgREST HTTP {exc.code}: {raw_err[:240]}",
                    status_code=int(exc.code),
                    retryable=retryable,
                )
                if not retryable or attempts > self.max_retries:
                    raise last_err from exc
            except (urllib.error.URLError, http.client.HTTPException, TimeoutError, json.JSONDecodeError) as exc:
                last_err = SupabaseError(
                    f"Falha de rede/JSON no Supabase PostgREST: {exc}",
                    retryable=True,
                )
                if attempts > self.max_retries:
                    raise last_err from exc

            if self.backoff_base_seconds > 0:
                time.sleep(self.backoff_base_seconds * (2 ** (attempts - 1)))

        assert last_err is not None
        raise last_err

    def upsert_lead(self, lead: LeadRecord) -> Any:
        row = asdict(lead)
        row["phone"] = normalize_phone(lead.phone)
        return self._request("POST", "leads?on_conflict=phone", row)

    def fetch_lead(self, raw_phone: str) -> dict[str, Any] | None:
        phone = urllib.parse.quote(normalize_phone(raw_phone))
        rows = self._request("GET", f"leads?phone=eq.{phone}&limit=1")
        return rows[0] if rows else None

    def insert_funnel_event(self, event: FunnelEvent) -> Any:
        return self._request("POST", "funnel_events?on_conflict=id", asdict(event))

    def insert_handoff_log(self, row: dict[str, Any]) -> Any:
        return self._request("POST", "handoff_logs?on_conflict=id", row)

    def upsert_followup_job(self, job: FollowUpJob) -> Any:
        return self._request("POST", "followup_jobs?on_conflict=id", asdict(job))

    def health_check(self) -> bool:
        try:
            self._request("GET", "leads?select=phone&limit=1")
            return True
        except SupabaseError:
            return False


class SupabaseMirroredStorage(SQLiteStorage):
    """Persistência híbrida: SQLite transacional local primeiro + espelhamento resiliente no Supabase."""

    def __init__(
        self,
        db_path: str | Path,
        *,
        mirror: SupabaseLeadMirror,
    ) -> None:
        super().__init__(db_path)
        self.mirror = mirror
        self.mirror_errors_count = 0
        self.last_mirror_error: str | None = None

    def _safe_mirror(self, fn_name: str, call: Any) -> None:
        try:
            call()
        except SupabaseError as exc:
            self.mirror_errors_count += 1
            self.last_mirror_error = f"{fn_name}: {exc}"
            logger.warning("Erro ao espelhar %s no Supabase (SQLite preservado): %s", fn_name, exc)

    def save_lead(self, lead: LeadRecord) -> LeadRecord:
        saved = super().save_lead(lead)
        self._safe_mirror("upsert_lead", lambda: self.mirror.upsert_lead(saved))
        return saved

    def record_funnel_event(self, event: FunnelEvent) -> None:
        super().record_funnel_event(event)
        self._safe_mirror("insert_funnel_event", lambda: self.mirror.insert_funnel_event(event))

    def create_followup_job(self, job: FollowUpJob) -> FollowUpJob:
        created = super().create_followup_job(job)
        self._safe_mirror("upsert_followup_job", lambda: self.mirror.upsert_followup_job(created))
        return created

    def update_followup_job(
        self,
        job_id: str,
        status: Literal["PENDING", "SENT", "CANCELLED", "BLOCKED", "FAILED"],
        executed_at: str,
        block_reason: str | None = None,
    ) -> None:
        super().update_followup_job(job_id, status, executed_at, block_reason)
        with self._lock:
            row = self._conn.execute("SELECT * FROM followup_jobs WHERE id = ?", (job_id,)).fetchone()
        if row:
            job = FollowUpJob(
                id=row["id"],
                phone=row["phone"],
                stage=int(row["stage"]),
                scheduled_for=row["scheduled_for"],
                status=row["status"],
                block_reason=row["block_reason"],
                payload=json.loads(row["payload_json"]),
                created_at=row["created_at"],
                executed_at=row["executed_at"],
            )
            self._safe_mirror("upsert_followup_job", lambda: self.mirror.upsert_followup_job(job))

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
        super().insert_handoff_log(
            handoff_id=handoff_id,
            phone=phone,
            customer_name=customer_name,
            reason=reason,
            secondary_reasons=secondary_reasons,
            triggered_by=triggered_by,
            sentiment_score=sentiment_score,
            summary=summary,
            executive_summary=executive_summary,
            vcard_payload=vcard_payload,
            vendor_phone=vendor_phone,
            created_at=created_at,
        )
        mirror_row = {
            "id": handoff_id,
            "phone": normalize_phone(phone),
            "customer_name": customer_name,
            "reason": reason,
            "secondary_reasons_json": secondary_reasons,
            "triggered_by": triggered_by,
            "sentiment_score": sentiment_score,
            "summary": summary,
            "executive_summary_json": executive_summary,
            "vcard_payload": vcard_payload,
            "vendor_phone": vendor_phone,
            "created_at": created_at,
        }
        self._safe_mirror("insert_handoff_log", lambda: self.mirror.insert_handoff_log(mirror_row))


def create_storage_from_env(default_sqlite_path: str = "data/rov_core.db") -> SQLiteStorage:
    db_path = os.getenv("ROV_SQLITE_PATH", default_sqlite_path)
    mirror_enabled = os.getenv("ROV_SUPABASE_MIRROR", "true").lower() in ("1", "true", "yes")
    supa_url = os.getenv("SUPABASE_URL", "").strip()
    supa_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    if (
        mirror_enabled
        and supa_url
        and supa_key
        and "[PREENCHER" not in supa_url
        and "[PREENCHER" not in supa_key
    ):
        mirror = SupabaseLeadMirror(url=supa_url, service_role_key=supa_key)
        return SupabaseMirroredStorage(db_path, mirror=mirror)

    return SQLiteStorage(db_path)
