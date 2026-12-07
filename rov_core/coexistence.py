"""Gerenciador de Coexistência Meta Cloud API + WhatsApp Business App no mesmo número."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from rov_core.persistence import SQLiteStorage, parse_iso_datetime, utc_now_iso
from rov_core.phone import normalize_phone

CoexistenceMode = Literal["AI_ACTIVE", "HUMAN_HANDOFF", "HUMAN_ECHO_PAUSED"]


@dataclass(slots=True)
class CoexistenceEvaluation:
    allowed: bool
    mode: CoexistenceMode
    reason: str | None = None


class CoexistenceManager:
    """Persiste e avalia estados de pausa por handoff ou eco humano (smb_message_echoes)."""

    def __init__(
        self,
        storage: SQLiteStorage,
        *,
        echo_pause_cooldown_minutes: int = 45,
    ) -> None:
        self.storage = storage
        self.echo_pause_cooldown_minutes = echo_pause_cooldown_minutes
        self._echo_pauses_count = 0

    def get_state(self, raw_phone: str) -> dict[str, str | None]:
        phone = normalize_phone(raw_phone)
        row = self.storage.get_coexistence_row(phone)
        if row:
            return row
        return {"phone": phone, "mode": "AI_ACTIVE"}

    def should_bot_respond(
        self, raw_phone: str, now: datetime | None = None
    ) -> CoexistenceEvaluation:
        phone = normalize_phone(raw_phone)
        lead = self.storage.get_lead(phone)
        if lead and lead.human_takeover:
            return CoexistenceEvaluation(
                allowed=False,
                mode="HUMAN_HANDOFF",
                reason="Conversa assumida por humano (human_takeover=True)",
            )

        state = self.storage.get_coexistence_row(phone)
        if not state or state["mode"] == "AI_ACTIVE":
            return CoexistenceEvaluation(allowed=True, mode="AI_ACTIVE")

        now_dt = now or datetime.now(UTC)
        if state["mode"] == "HUMAN_ECHO_PAUSED" and state.get("auto_resume_at"):
            resume_dt = parse_iso_datetime(state["auto_resume_at"])
            now_utc = parse_iso_datetime(utc_now_iso(now_dt))
            if resume_dt and now_utc and now_utc >= resume_dt:
                self.storage.upsert_coexistence_row(
                    {
                        "phone": phone,
                        "mode": "AI_ACTIVE",
                        "resumed_at": utc_now_iso(now_dt),
                        "resumed_by": "AUTO_ECHO_COOLDOWN",
                    }
                )
                return CoexistenceEvaluation(allowed=True, mode="AI_ACTIVE")

        reason = (
            f"Conversa em atendimento humano ({state.get('handoff_reason') or 'HANDOFF'})"
            if state["mode"] == "HUMAN_HANDOFF"
            else "Conversa pausada porque um atendente respondeu pelo WhatsApp Business App"
        )
        return CoexistenceEvaluation(
            allowed=False,
            mode=state["mode"],
            reason=reason,
        )

    def pause_for_handoff(
        self,
        raw_phone: str,
        *,
        handoff_id: str,
        reason: str,
        now: datetime | None = None,
    ) -> dict[str, str | None]:
        phone = normalize_phone(raw_phone)
        state: dict[str, str | None] = {
            "phone": phone,
            "mode": "HUMAN_HANDOFF",
            "paused_at": utc_now_iso(now),
            "paused_by": "SYSTEM_HANDOFF",
            "handoff_id": handoff_id,
            "handoff_reason": reason,
        }
        self.storage.upsert_coexistence_row(state)
        return state

    def pause_from_human_echo(
        self,
        raw_phone: str,
        *,
        echo_message_id: str,
        now: datetime | None = None,
    ) -> dict[str, str | None]:
        phone = normalize_phone(raw_phone)
        current = self.storage.get_coexistence_row(phone)
        if not current or current["mode"] == "AI_ACTIVE":
            self._echo_pauses_count += 1

        now_iso = utc_now_iso(now)
        auto_resume_at: str | None = None
        if self.echo_pause_cooldown_minutes > 0:
            base_dt = parse_iso_datetime(now_iso)
            assert base_dt is not None
            auto_resume_at = (
                base_dt + timedelta(minutes=self.echo_pause_cooldown_minutes)
            ).isoformat()

        mode = "HUMAN_HANDOFF" if (current and current["mode"] == "HUMAN_HANDOFF") else "HUMAN_ECHO_PAUSED"
        state: dict[str, str | None] = {
            "phone": phone,
            "mode": mode,
            "paused_at": (current or {}).get("paused_at") or now_iso,
            "paused_by": (current or {}).get("paused_by") or "WHATSAPP_BUSINESS_APP_ECHO",
            "handoff_id": (current or {}).get("handoff_id"),
            "handoff_reason": (current or {}).get("handoff_reason"),
            "last_echo_message_id": echo_message_id,
            "last_human_echo_at": now_iso,
            "auto_resume_at": auto_resume_at if mode == "HUMAN_ECHO_PAUSED" else None,
        }
        self.storage.upsert_coexistence_row(state)
        return state

    def resume_ai(
        self,
        raw_phone: str,
        *,
        resumed_by: str,
        now: datetime | None = None,
    ) -> dict[str, str | None]:
        phone = normalize_phone(raw_phone)
        now_iso = utc_now_iso(now)
        state: dict[str, str | None] = {
            "phone": phone,
            "mode": "AI_ACTIVE",
            "resumed_at": now_iso,
            "resumed_by": resumed_by,
        }
        self.storage.upsert_coexistence_row(state)

        lead = self.storage.get_lead(phone)
        if lead:
            lead.human_takeover = False
            if lead.status_funil == "TRANSBORDO_HUMANO":
                lead.status_funil = "EM_ATENDIMENTO"
            lead.updated_at = now_iso
            self.storage.save_lead(lead)
        return state

    def get_echo_pauses_count(self) -> int:
        return self._echo_pauses_count

    def list_paused_states(self) -> list[dict[str, str | None]]:
        return self.storage.list_paused_coexistence()
