"""Motor de Reengajamento (Follow-up em 2 Etapas: 24h e 36h-48h) + Campanhas Éticas de Base Própria."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from rov_core.config import MediaAsset, VerticalConfig
from rov_core.guardrails import GuardrailsEngine, MetaAntiBanGuardrail
from rov_core.meta_client import MetaAPIError, MetaWhatsAppClient, sanitize_template_param_text
from rov_core.persistence import (
    ConversationMessage,
    FollowUpJob,
    FunnelLogger,
    LeadRecord,
    SQLiteStorage,
    is_media_cache_fresh,
    parse_iso_datetime,
)


@dataclass(slots=True)
class FollowUpExecutionItem:
    job_id: str
    phone: str
    stage: int
    status: str
    reason: str | None = None
    message_id: str | None = None
    used_template: bool = False
    used_view_once_catalog_image: bool = False


@dataclass(slots=True)
class FollowUpRunReport:
    processed_count: int
    sent_count: int
    blocked_count: int
    failed_count: int
    items: list[FollowUpExecutionItem] = field(default_factory=list)


@dataclass(slots=True)
class CampaignDecision:
    phone: str
    sent: bool
    reason: str | None = None
    message_id: str | None = None
    violations: list[str] = field(default_factory=list)


@dataclass(slots=True)
class OutboundCampaignReport:
    campaign_type: str
    sent_count: int
    blocked_count: int
    decisions: list[CampaignDecision] = field(default_factory=list)


class FollowUpScheduler:
    """Agendador de Follow-up comportamental em 2 etapas (Janela 24h + Template 36-48h)."""

    _INELIGIBLE_FUNNEL_STATUSES = {
        "CONVERTIDO",
        "TRANSBORDO_HUMANO",
        "OPT_OUT",
        "DESCARTADO_SPAM",
        "PERDIDO_INATIVIDADE",
    }

    def __init__(
        self,
        *,
        config: VerticalConfig,
        storage: SQLiteStorage,
        funnel_logger: FunnelLogger,
        guardrails: GuardrailsEngine,
        meta_client: MetaWhatsAppClient,
    ) -> None:
        self.config = config
        self.storage = storage
        self.funnel_logger = funnel_logger
        self.guardrails = guardrails
        self.meta_client = meta_client

    def schedule_for_lead(
        self,
        lead: LeadRecord,
        *,
        now: datetime,
    ) -> list[FollowUpJob]:
        """Agenda sequência 24h (Etapa 1) e 36-48h (Etapa 2) após inatividade com interesse."""
        if not self.config.followup.enabled:
            return []

        now_utc = now if now.tzinfo else now.replace(tzinfo=UTC)
        now_utc = now_utc.astimezone(UTC)
        now_iso = now_utc.isoformat()

        self.storage.cancel_pending_followups(lead.phone, "RESCHEDULED_ON_ACTIVITY", now_iso)

        if (
            lead.opt_out
            or lead.human_takeover
            or lead.handoff_realizado
            or lead.nivel_intencao in ("BRINCALHAO_SPAM", "BAIXO")
            or lead.status_funil in self._INELIGIBLE_FUNNEL_STATUSES
        ):
            return []

        has_interest = (
            bool(lead.interested_products)
            or bool(lead.draft_state.get("pizzas"))
            or bool(lead.draft_state.get("items"))
            or bool(lead.draft_state.get("beverages"))
            or lead.status_funil
            in ("EM_ATENDIMENTO", "QUALIFICADO", "AGUARDANDO_HORARIO", "AGUARDANDO_CONFIRMACAO")
        )
        if not has_interest:
            return []

        stage1_hours = min(max(self.config.followup.stage1_delay_hours, 0.25), 23.5)
        stage2_hours = min(
            max(self.config.followup.stage2_delay_hours, self.config.followup.stage2_min_hours),
            self.config.followup.stage2_max_hours,
        )

        context_snapshot = {
            "interested_products": list(lead.interested_products),
            "pickup_time": lead.draft_state.get("pickup_time"),
            "stage": lead.draft_state.get("stage"),
            "order_summary": lead.draft_state.get("order_summary")
            or lead.draft_state.get("pizzas_summary"),
        }

        job1 = self.storage.create_followup_job(
            FollowUpJob(
                id=f"fup1-{uuid.uuid4().hex[:10]}",
                phone=lead.phone,
                stage=1,
                scheduled_for=(now_utc + timedelta(hours=stage1_hours)).isoformat(),
                status="PENDING",
                payload=context_snapshot,
                created_at=now_iso,
            )
        )
        job2 = self.storage.create_followup_job(
            FollowUpJob(
                id=f"fup2-{uuid.uuid4().hex[:10]}",
                phone=lead.phone,
                stage=2,
                scheduled_for=(now_utc + timedelta(hours=stage2_hours)).isoformat(),
                status="PENDING",
                payload=context_snapshot,
                created_at=now_iso,
            )
        )
        return [job1, job2]

    def process_due_followups(self, now: datetime | None = None) -> FollowUpRunReport:
        now_dt = now or datetime.now(UTC)
        now_utc = now_dt if now_dt.tzinfo else now_dt.replace(tzinfo=UTC)
        now_utc = now_utc.astimezone(UTC)
        now_iso = now_utc.isoformat()

        due_jobs = self.storage.list_due_followup_jobs(now_utc)
        report = FollowUpRunReport(processed_count=0, sent_count=0, blocked_count=0, failed_count=0)

        for job in due_jobs:
            report.processed_count += 1
            lead = self.storage.get_lead(job.phone)
            if not lead:
                self.storage.update_followup_job(job.id, "CANCELLED", now_iso, "LEAD_NOT_FOUND")
                report.blocked_count += 1
                report.items.append(
                    FollowUpExecutionItem(job.id, job.phone, job.stage, "CANCELLED", "LEAD_NOT_FOUND")
                )
                continue

            if (
                lead.opt_out
                or lead.human_takeover
                or lead.handoff_realizado
                or lead.nivel_intencao in ("BRINCALHAO_SPAM", "BAIXO")
                or lead.status_funil in self._INELIGIBLE_FUNNEL_STATUSES
            ):
                reason = "OPT_OUT" if lead.opt_out else f"INELIGIBLE_{lead.status_funil}_{lead.nivel_intencao}"
                self.storage.update_followup_job(job.id, "CANCELLED", now_iso, reason)
                report.blocked_count += 1
                report.items.append(
                    FollowUpExecutionItem(job.id, job.phone, job.stage, "CANCELLED", reason)
                )
                continue

            if job.stage == 1:
                item = self._execute_stage1(job, lead, now_utc, now_iso)
            else:
                item = self._execute_stage2(job, lead, now_utc, now_iso)

            report.items.append(item)
            if item.status == "SENT":
                report.sent_count += 1
            elif item.status == "FAILED":
                report.failed_count += 1
            else:
                report.blocked_count += 1

        return report

    def _execute_stage1(
        self,
        job: FollowUpJob,
        lead: LeadRecord,
        now_utc: datetime,
        now_iso: str,
    ) -> FollowUpExecutionItem:
        if lead.etapa_followup >= 1:
            self.storage.update_followup_job(job.id, "CANCELLED", now_iso, "STAGE1_ALREADY_SENT")
            return FollowUpExecutionItem(job.id, lead.phone, 1, "CANCELLED", "STAGE1_ALREADY_SENT")

        auth = self.guardrails.authorize_outbound(
            lead=lead,
            kind="FOLLOWUP_STAGE1",
            now=now_utc,
        )
        if not auth.allowed:
            self.storage.update_followup_job(job.id, "BLOCKED", now_iso, auth.reason_code)
            return FollowUpExecutionItem(job.id, lead.phone, 1, "BLOCKED", auth.reason_code)

        caption = self._build_stage1_message(lead, job)[:1024]
        cdc_check = self.guardrails.validate_reply_text(
            caption,
            is_proactive_outbound=True,
        )
        if not cdc_check.allowed:
            self.storage.update_followup_job(job.id, "BLOCKED", now_iso, cdc_check.reason_code)
            return FollowUpExecutionItem(job.id, lead.phone, 1, "BLOCKED", cdc_check.reason_code)

        asset = self._resolve_catalog_media(lead)
        try:
            used_image = False
            if asset is not None:
                resp = self.meta_client.send_catalog_image_view_once(
                    lead.phone,
                    asset,
                    caption=caption,
                    storage=self.storage,
                    now_iso=now_iso,
                    metadata={"followup_stage": 1, "job_id": job.id},
                )
                used_image = True
            else:
                resp = self.meta_client.send_text_message(
                    lead.phone,
                    caption,
                    metadata={"followup_stage": 1, "job_id": job.id},
                )
        except MetaAPIError as exc:
            return self._handle_meta_send_error(job, lead, exc, now_iso)

        msg_id = str((resp.get("messages") or [{}])[0].get("id") or f"fup1-{job.id}")
        self.guardrails.record_dispatch(lead.phone, "FOLLOWUP_STAGE1", now_utc)
        lead.etapa_followup = 1
        lead.last_followup_at = now_iso
        lead.last_outbound_at = now_iso
        lead.updated_at = now_iso
        self.storage.save_lead(lead)
        self.storage.append_message(
            ConversationMessage(
                id=msg_id,
                phone=lead.phone,
                role="AI",
                text=caption,
                message_type="image_view_once" if used_image else "text",
                timestamp=now_iso,
            )
        )
        self.storage.update_followup_job(job.id, "SENT", now_iso)
        self.funnel_logger.transition(
            lead,
            to_status=lead.status_funil,
            event_name="FOLLOWUP_STAGE1_SENT",
            metadata={"job_id": job.id, "used_catalog_image_view_once": used_image},
            now=now_utc,
        )
        return FollowUpExecutionItem(
            job_id=job.id,
            phone=lead.phone,
            stage=1,
            status="SENT",
            message_id=msg_id,
            used_template=False,
            used_view_once_catalog_image=used_image,
        )

    def _execute_stage2(
        self,
        job: FollowUpJob,
        lead: LeadRecord,
        now_utc: datetime,
        now_iso: str,
    ) -> FollowUpExecutionItem:
        if lead.etapa_followup >= 2:
            self.storage.update_followup_job(job.id, "CANCELLED", now_iso, "STAGE2_ALREADY_SENT")
            return FollowUpExecutionItem(job.id, lead.phone, 2, "CANCELLED", "STAGE2_ALREADY_SENT")

        inbound_dt = parse_iso_datetime(lead.last_inbound_at)
        if inbound_dt is None:
            self.storage.update_followup_job(job.id, "BLOCKED", now_iso, "NO_INBOUND_TIMESTAMP")
            return FollowUpExecutionItem(job.id, lead.phone, 2, "BLOCKED", "NO_INBOUND_TIMESTAMP")

        elapsed_hours = (now_utc - inbound_dt.astimezone(UTC)).total_seconds() / 3600.0
        if elapsed_hours < self.config.followup.stage2_min_hours:
            self.storage.update_followup_job(job.id, "BLOCKED", now_iso, "BEFORE_36H_WINDOW")
            return FollowUpExecutionItem(job.id, lead.phone, 2, "BLOCKED", "BEFORE_36H_WINDOW")
        if elapsed_hours > self.config.followup.stage2_max_hours:
            self.storage.update_followup_job(job.id, "BLOCKED", now_iso, "AFTER_48H_WINDOW")
            self.funnel_logger.transition(
                lead,
                to_status="PERDIDO_INATIVIDADE",
                event_name="LEAD_LOST_AFTER_48H",
                now=now_utc,
            )
            return FollowUpExecutionItem(job.id, lead.phone, 2, "BLOCKED", "AFTER_48H_WINDOW")

        template_name = self.config.followup.stage2_template_name
        auth = self.guardrails.authorize_outbound(
            lead=lead,
            kind="FOLLOWUP_STAGE2_TEMPLATE",
            now=now_utc,
            template_name=template_name,
        )
        if not auth.allowed:
            self.storage.update_followup_job(job.id, "BLOCKED", now_iso, auth.reason_code)
            return FollowUpExecutionItem(job.id, lead.phone, 2, "BLOCKED", auth.reason_code)

        greeting_name = sanitize_template_param_text(lead.name or "cliente", fallback="cliente")
        interest_label = sanitize_template_param_text(
            self._describe_interest(lead, job), fallback="seu atendimento"
        )
        preview_text = self.config.followup.stage2_preview_template.format(
            greeting_name=greeting_name,
            brand_name=self.config.brand_name,
            interest=interest_label,
            payment_text=self.config.commercial_rules.accepted_payment_methods_text,
        )
        cdc_check = self.guardrails.validate_reply_text(
            preview_text,
            is_proactive_outbound=True,
        )
        if not cdc_check.allowed:
            self.storage.update_followup_job(job.id, "BLOCKED", now_iso, cdc_check.reason_code)
            return FollowUpExecutionItem(job.id, lead.phone, 2, "BLOCKED", cdc_check.reason_code)

        components: list[dict[str, Any]] = [
            {
                "type": "body",
                "parameters": [
                    {"type": "text", "text": greeting_name},
                    {"type": "text", "text": interest_label},
                ],
            }
        ]
        if self.config.followup.stage2_template_has_image_header:
            asset = self._resolve_catalog_media(lead)
            if asset is not None:
                cached_row = self.storage.get_media_cache(asset.asset_key)
                if cached_row is not None:
                    fresh_id = (
                        str(cached_row["meta_media_id"])
                        if is_media_cache_fresh(
                            cached_row, now_utc, self.config.meta.media_cache_ttl_days
                        )
                        else None
                    )
                else:
                    fresh_id = asset.meta_media_id
                header_img: dict[str, Any] = (
                    {"id": fresh_id} if fresh_id else {"link": asset.image_url}
                )
                components.insert(
                    0,
                    {
                        "type": "header",
                        "parameters": [{"type": "image", "image": header_img}],
                    },
                )

        try:
            resp = self.meta_client.send_template_message(
                lead.phone,
                template_name,
                self.config.followup.template_language_code,
                components,
                rendered_preview_text=preview_text,
                metadata={"followup_stage": 2, "job_id": job.id},
            )
        except MetaAPIError as exc:
            return self._handle_meta_send_error(
                job, lead, exc, now_iso, template_name=template_name
            )

        msg_id = str((resp.get("messages") or [{}])[0].get("id") or f"fup2-{job.id}")
        self.guardrails.record_dispatch(lead.phone, "FOLLOWUP_STAGE2_TEMPLATE", now_utc)
        lead.etapa_followup = 2
        lead.last_followup_at = now_iso
        lead.last_outbound_at = now_iso
        lead.updated_at = now_iso
        self.storage.save_lead(lead)
        self.storage.append_message(
            ConversationMessage(
                id=msg_id,
                phone=lead.phone,
                role="AI",
                text=preview_text,
                message_type="template",
                timestamp=now_iso,
            )
        )
        self.storage.update_followup_job(job.id, "SENT", now_iso)
        self.funnel_logger.transition(
            lead,
            to_status=lead.status_funil,
            event_name="FOLLOWUP_STAGE2_TEMPLATE_SENT",
            metadata={"job_id": job.id, "template_name": template_name},
            now=now_utc,
        )
        return FollowUpExecutionItem(
            job_id=job.id,
            phone=lead.phone,
            stage=2,
            status="SENT",
            message_id=msg_id,
            used_template=True,
            used_view_once_catalog_image=False,
        )

    def _handle_meta_send_error(
        self,
        job: FollowUpJob,
        lead: LeadRecord,
        exc: MetaAPIError,
        now_iso: str,
        *,
        template_name: str | None = None,
    ) -> FollowUpExecutionItem:
        action = MetaAntiBanGuardrail.classify_meta_error(exc.code)
        self.storage.update_followup_job(job.id, "FAILED", now_iso, action.classification)
        if action.pause_followup:
            self.storage.cancel_pending_followups(lead.phone, action.classification, now_iso)
        if action.block_template and template_name:
            self.storage.block_template(template_name, action.classification, now_iso)
        self.storage.add_alert(
            alert_id=f"alert-meta-{uuid.uuid4().hex[:8]}",
            recipient=self.config.primary_handoff_vendor_id,
            category="META_ANTI_BAN",
            severity="WARNING",
            title=f"[Meta API {exc.code}] {action.classification}",
            body=f"Falha ao enviar follow-up etapa {job.stage} para {lead.phone}: {action.recommended_action}",
            metadata={"error_code": exc.code, "phone": lead.phone, "job_id": job.id},
            created_at=now_iso,
        )
        return FollowUpExecutionItem(
            job_id=job.id,
            phone=lead.phone,
            stage=job.stage,
            status="FAILED",
            reason=action.classification,
        )

    def _resolve_catalog_media(self, lead: LeadRecord) -> MediaAsset | None:
        draft_items = lead.draft_state.get("items") or lead.draft_state.get("pizzas") or []
        for entry in draft_items:
            for fl in entry.get("flavors") or []:
                asset = self.config.catalog.find_media_for_item(str(fl.get("id", "")))
                if asset is not None:
                    return asset
            if entry.get("item_id"):
                asset = self.config.catalog.find_media_for_item(str(entry["item_id"]))
                if asset is not None:
                    return asset
        for prod_name in lead.interested_products:
            for item in self.config.catalog.items:
                if item.name == prod_name and item.media_asset_key:
                    asset = self.config.catalog.media_assets.get(item.media_asset_key)
                    if asset:
                        return asset
        return self.config.catalog.media_assets.get("catalog_highlight")

    def _describe_interest(self, lead: LeadRecord, job: FollowUpJob) -> str:
        if lead.draft_state.get("order_summary"):
            return str(lead.draft_state["order_summary"])
        if lead.draft_state.get("pizzas_summary"):
            return str(lead.draft_state["pizzas_summary"])
        if lead.interested_products:
            return ", ".join(lead.interested_products[:2])
        if job.payload.get("order_summary"):
            return str(job.payload["order_summary"])
        return "seu atendimento"

    def _build_stage1_message(self, lead: LeadRecord, job: FollowUpJob) -> str:
        greeting = f"Oi, {lead.name}!" if lead.name else "Oi!"
        interest = self._describe_interest(lead, job)
        payment_text = self.config.commercial_rules.accepted_payment_methods_text
        if lead.status_funil == "AGUARDANDO_HORARIO":
            return self.config.followup.stage1_waiting_time_template.format(
                greeting=greeting,
                interest=interest,
                brand_name=self.config.brand_name,
                payment_text=payment_text,
            )
        if lead.status_funil == "AGUARDANDO_CONFIRMACAO":
            pickup_time = lead.draft_state.get("pickup_time") or "o horário combinado"
            return self.config.followup.stage1_confirm_template.format(
                greeting=greeting,
                interest=interest,
                pickup_time=pickup_time,
                brand_name=self.config.brand_name,
                payment_text=payment_text,
            )
        return self.config.followup.stage1_interest_template.format(
            greeting=greeting,
            interest=interest,
            brand_name=self.config.brand_name,
            payment_text=payment_text,
        )


class OutboundCampaignManager:
    """Campanhas ativas éticas para base própria (recorrentes e promoções com opt-out)."""

    def __init__(
        self,
        *,
        config: VerticalConfig,
        storage: SQLiteStorage,
        guardrails: GuardrailsEngine,
        meta_client: MetaWhatsAppClient,
    ) -> None:
        self.config = config
        self.storage = storage
        self.guardrails = guardrails
        self.meta_client = meta_client
        self.sent_count = 0
        self.blocked_count = 0

    def _local_info(self, now: datetime) -> tuple[str, int, int]:
        tz = ZoneInfo(self.config.timezone)
        now_utc = now if now.tzinfo else now.replace(tzinfo=UTC)
        local_dt = now_utc.astimezone(tz)
        date_str = local_dt.strftime("%Y-%m-%d")
        day_of_week = (local_dt.weekday() + 1) % 7
        time_minutes = local_dt.hour * 60 + local_dt.minute
        return date_str, day_of_week, time_minutes

    def _has_ordered_today(self, lead: LeadRecord, local_date: str) -> bool:
        if lead.last_order_at:
            dt = parse_iso_datetime(lead.last_order_at)
            if dt and self._local_info(dt)[0] == local_date:
                return True
        for entry in lead.order_history:
            dt = parse_iso_datetime(entry.get("created_at"))
            if dt and self._local_info(dt)[0] == local_date:
                return True
        return False

    def _is_in_cooldown(self, lead: LeadRecord, now: datetime) -> bool:
        if not lead.last_outbound_at:
            return False
        last_dt = parse_iso_datetime(lead.last_outbound_at)
        if not last_dt:
            return False
        now_utc = now if now.tzinfo else now.replace(tzinfo=UTC)
        return (now_utc.astimezone(UTC) - last_dt.astimezone(UTC)) < timedelta(
            days=self.config.followup.outbound_cooldown_days
        )

    def _record_campaign_meta_error(
        self,
        *,
        lead: LeadRecord,
        template_name: str,
        exc: MetaAPIError,
        now_iso: str,
        campaign_type: str,
    ) -> CampaignDecision:
        action = MetaAntiBanGuardrail.classify_meta_error(exc.code)
        if action.pause_followup:
            self.storage.cancel_pending_followups(lead.phone, action.classification, now_iso)
        if action.block_template:
            self.storage.block_template(template_name, action.classification, now_iso)
        self.storage.add_alert(
            alert_id=f"alert-meta-{uuid.uuid4().hex[:8]}",
            recipient=self.config.primary_handoff_vendor_id,
            category="META_ANTI_BAN",
            severity="WARNING",
            title=f"[Meta API {exc.code}] {action.classification} ({campaign_type})",
            body=f"Falha ao enviar campanha {campaign_type} para {lead.phone}: {action.recommended_action}",
            metadata={"error_code": exc.code, "phone": lead.phone, "template_name": template_name},
            created_at=now_iso,
        )
        return CampaignDecision(
            lead.phone,
            False,
            action.classification,
            violations=[action.recommended_action],
        )

    def run_recurring_reminder_campaign(
        self,
        *,
        now: datetime | None = None,
        leads: list[LeadRecord] | None = None,
    ) -> OutboundCampaignReport:
        now_dt = now or datetime.now(UTC)
        now_utc = now_dt if now_dt.tzinfo else now_dt.replace(tzinfo=UTC)
        now_utc = now_utc.astimezone(UTC)
        now_iso = now_utc.isoformat()

        target_leads = leads if leads is not None else self.storage.list_leads()
        local_date, day_of_week, time_minutes = self._local_info(now_utc)
        h_str, m_str = self.config.followup.recurring_trigger_time_hhmm.split(":")
        trigger_minutes = int(h_str) * 60 + int(m_str)

        decisions: list[CampaignDecision] = []
        sent = 0
        blocked = 0

        if time_minutes < trigger_minutes:
            for lead in target_leads:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "BEFORE_TRIGGER_TIME"))
            return OutboundCampaignReport("RECURRING_REMINDER", 0, blocked, decisions)

        template_name = self.config.followup.recurring_template_name
        for lead in target_leads:
            if lead.opt_out:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "OPTED_OUT"))
                continue
            if not lead.is_existing_customer:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "NOT_EXISTING_CUSTOMER"))
                continue
            if not lead.has_consent:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "NO_CONSENT"))
                continue
            if day_of_week not in lead.typical_order_days:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "NOT_USUAL_DAY"))
                continue
            if self._has_ordered_today(lead, local_date):
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "ALREADY_ORDERED_TODAY"))
                continue
            if self._is_in_cooldown(lead, now_utc):
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "COOLDOWN_ACTIVE"))
                continue

            auth = self.guardrails.authorize_outbound(
                lead=lead,
                kind="OUTBOUND_TEMPLATE",
                now=now_utc,
                template_name=template_name,
            )
            if not auth.allowed:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, auth.reason_code, violations=auth.violations))
                continue

            greeting_name = f", {lead.name}" if lead.name else ""
            body = self.config.followup.recurring_message_template.format(
                greeting_name=greeting_name,
                brand_name=self.config.brand_name,
                payment_text=self.config.commercial_rules.accepted_payment_methods_text,
            )
            cdc = self.guardrails.validate_reply_text(body, is_proactive_outbound=True)
            if not cdc.allowed:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "COMPLIANCE_VIOLATION", violations=cdc.violations))
                continue

            param_name = sanitize_template_param_text(lead.name or "cliente", fallback="cliente")
            try:
                resp = self.meta_client.send_template_message(
                    lead.phone,
                    template_name,
                    self.config.followup.template_language_code,
                    [{"type": "body", "parameters": [{"type": "text", "text": param_name}]}],
                    rendered_preview_text=body,
                    metadata={"campaign_type": "RECURRING_REMINDER"},
                )
            except MetaAPIError as exc:
                blocked += 1
                self.blocked_count += 1
                decisions.append(
                    self._record_campaign_meta_error(
                        lead=lead,
                        template_name=template_name,
                        exc=exc,
                        now_iso=now_iso,
                        campaign_type="RECURRING_REMINDER",
                    )
                )
                continue

            msg_id = str((resp.get("messages") or [{}])[0].get("id") or "")
            self.guardrails.record_dispatch(lead.phone, "OUTBOUND_TEMPLATE", now_utc)
            lead.last_outbound_at = now_iso
            self.storage.save_lead(lead)

            sent += 1
            self.sent_count += 1
            decisions.append(CampaignDecision(lead.phone, True, message_id=msg_id))

        return OutboundCampaignReport("RECURRING_REMINDER", sent, blocked, decisions)

    def send_promotional_campaign(
        self,
        *,
        promo_title: str,
        promo_message: str,
        now: datetime | None = None,
        leads: list[LeadRecord] | None = None,
    ) -> OutboundCampaignReport:
        now_dt = now or datetime.now(UTC)
        now_utc = now_dt if now_dt.tzinfo else now_dt.replace(tzinfo=UTC)
        now_utc = now_utc.astimezone(UTC)
        now_iso = now_utc.isoformat()

        target_leads = leads if leads is not None else self.storage.list_leads()
        footer = self.config.followup.promo_footer.format(
            payment_text=self.config.commercial_rules.accepted_payment_methods_text,
        )
        full_copy = f"{promo_title} — {promo_message} {footer}"
        cdc = self.guardrails.validate_reply_text(full_copy, is_proactive_outbound=True)
        decisions: list[CampaignDecision] = []

        if not cdc.allowed:
            for lead in target_leads:
                self.blocked_count += 1
                decisions.append(
                    CampaignDecision(lead.phone, False, "COMPLIANCE_VIOLATION", violations=cdc.violations)
                )
            return OutboundCampaignReport("OWN_BASE_PROMOTION", 0, len(target_leads), decisions)

        template_name = self.config.followup.promo_template_name
        safe_promo_param = sanitize_template_param_text(promo_message, fallback=promo_title or "-")
        sent = 0
        blocked = 0
        for lead in target_leads:
            if lead.opt_out:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "OPTED_OUT"))
                continue
            if not lead.is_existing_customer:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "NOT_EXISTING_CUSTOMER"))
                continue
            if not lead.has_consent:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "NO_CONSENT"))
                continue
            if self._is_in_cooldown(lead, now_utc):
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, "COOLDOWN_ACTIVE"))
                continue

            auth = self.guardrails.authorize_outbound(
                lead=lead,
                kind="OUTBOUND_TEMPLATE",
                now=now_utc,
                template_name=template_name,
            )
            if not auth.allowed:
                blocked += 1
                self.blocked_count += 1
                decisions.append(CampaignDecision(lead.phone, False, auth.reason_code, violations=auth.violations))
                continue

            param_name = sanitize_template_param_text(lead.name or "cliente", fallback="cliente")
            try:
                resp = self.meta_client.send_template_message(
                    lead.phone,
                    template_name,
                    self.config.followup.template_language_code,
                    [
                        {
                            "type": "body",
                            "parameters": [
                                {"type": "text", "text": param_name},
                                {"type": "text", "text": safe_promo_param},
                            ],
                        }
                    ],
                    rendered_preview_text=full_copy,
                    metadata={"campaign_type": "OWN_BASE_PROMOTION", "promo_title": promo_title},
                )
            except MetaAPIError as exc:
                blocked += 1
                self.blocked_count += 1
                decisions.append(
                    self._record_campaign_meta_error(
                        lead=lead,
                        template_name=template_name,
                        exc=exc,
                        now_iso=now_iso,
                        campaign_type="OWN_BASE_PROMOTION",
                    )
                )
                continue

            msg_id = str((resp.get("messages") or [{}])[0].get("id") or "")
            self.guardrails.record_dispatch(lead.phone, "OUTBOUND_TEMPLATE", now_utc)
            lead.last_outbound_at = now_iso
            self.storage.save_lead(lead)

            sent += 1
            self.sent_count += 1
            decisions.append(CampaignDecision(lead.phone, True, message_id=msg_id))

        return OutboundCampaignReport("OWN_BASE_PROMOTION", sent, blocked, decisions)
