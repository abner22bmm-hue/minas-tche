"""Orquestrador Central do ROV Core (100% Python, desacoplado de vertical)."""

from __future__ import annotations

import json
import logging
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal, Protocol

from rov_core.coexistence import CoexistenceManager, CoexistenceMode
from rov_core.config import VerticalConfig
from rov_core.followup import FollowUpRunReport, FollowUpScheduler, OutboundCampaignManager
from rov_core.governance import InternalGovernanceManager
from rov_core.guardrails import GuardrailsEngine, MetaAntiBanGuardrail
from rov_core.handoff import (
    HandoffExecutionResult,
    HandoffManager,
    HandoffReason,
    detect_handoff_trigger,
)
from rov_core.intent_filter import IntentFilter
from rov_core.llm_engine import AIEngine, LLMProvider, estimate_tokens
from rov_core.meta_client import (
    MetaAPIError,
    MetaWhatsAppClient,
    MockMetaWhatsAppClient,
    WebhookChallengeResult,
    parse_meta_webhook_events,
    verify_webhook_challenge,
    verify_webhook_signature,
)
from rov_core.persistence import (
    ConversationMessage,
    FunnelLogger,
    FunnelStatus,
    LeadRecord,
    SQLiteStorage,
    parse_iso_datetime,
    utc_now_iso,
)
from rov_core.phone import normalize_phone

logger = logging.getLogger(__name__)


@dataclass(slots=True)
class VerticalHandoffRequest:
    reason: HandoffReason
    triggered_by: str
    summary: str
    is_critical_complaint: bool = False


@dataclass(slots=True)
class VerticalTurnResult:
    handled: bool
    reply_text: str = ""
    next_funnel_status: FunnelStatus | None = None
    order_submitted: dict[str, Any] | None = None
    handoff_request: VerticalHandoffRequest | None = None
    attach_catalog_media_key: str | None = None
    allowed_extra_prices: set[float] = field(default_factory=set)
    schedule_followup: bool = True


class VerticalHandler(Protocol):
    """Interface que cada vertical (ex.: Minas Tchê) implementa para plugar no ROV Core."""

    def handle_inbound(
        self,
        *,
        lead: LeadRecord,
        text: str,
        message_id: str,
        now: datetime,
        governance: InternalGovernanceManager,
    ) -> VerticalTurnResult: ...


@dataclass(slots=True)
class ProcessedEventSummary:
    message_id: str
    customer_phone: str
    action: Literal[
        "AI_REPLIED",
        "HANDOFF_TRIGGERED",
        "OPT_OUT_CONFIRMED",
        "LGPD_PII_BLOCKED",
        "SPAM_OR_PRANK_FILTERED",
        "LOW_INTENT_REPLIED",
        "IGNORED_PAUSED",
        "HUMAN_ECHO_PAUSED",
        "DUPLICATE_IGNORED",
        "STATUS_RECORDED",
    ]
    coexistence_mode: CoexistenceMode | None = None
    reply_text: str | None = None
    order_submitted: dict[str, Any] | None = None
    handoff_result: HandoffExecutionResult | None = None
    funnel_status: str | None = None
    nivel_intencao: str | None = None
    used_catalog_media_view_once: bool = False


@dataclass(slots=True)
class ProcessWebhookResult:
    accepted: bool
    status_code: int
    error: str | None = None
    events: list[ProcessedEventSummary] = field(default_factory=list)


class ROVCoreOrchestrator:
    """Orquestrador unificado ROV Core: Meta Webhook -> LGPD/Anti-Ban -> Coexistência -> Intenção -> IA/Vertical -> Funil/Follow-up."""

    def __init__(
        self,
        *,
        config: VerticalConfig,
        vertical_handler: VerticalHandler | None = None,
        storage: SQLiteStorage | None = None,
        meta_client: MetaWhatsAppClient | None = None,
        llm_provider: LLMProvider | None = None,
    ) -> None:
        self.config = config
        self.storage = storage or SQLiteStorage(":memory:")
        self.meta_client: MetaWhatsAppClient = meta_client or MockMetaWhatsAppClient()
        self.vertical_handler = vertical_handler

        self.funnel_logger = FunnelLogger(self.storage)
        self.guardrails = GuardrailsEngine(self.config, self.storage)
        self.intent_filter = IntentFilter()
        self.coexistence = CoexistenceManager(
            self.storage,
            echo_pause_cooldown_minutes=self.config.meta.echo_pause_cooldown_minutes,
        )
        self.ai_engine = AIEngine(
            config=self.config,
            storage=self.storage,
            guardrails=self.guardrails,
            provider=llm_provider,
        )
        self.handoff_manager = HandoffManager(
            config=self.config,
            storage=self.storage,
            funnel_logger=self.funnel_logger,
            coexistence=self.coexistence,
            meta_client=self.meta_client,
        )
        self.followup_scheduler = FollowUpScheduler(
            config=self.config,
            storage=self.storage,
            funnel_logger=self.funnel_logger,
            guardrails=self.guardrails,
            meta_client=self.meta_client,
        )
        self.outbound_campaigns = OutboundCampaignManager(
            config=self.config,
            storage=self.storage,
            guardrails=self.guardrails,
            meta_client=self.meta_client,
        )
        self.governance = InternalGovernanceManager(
            config=self.config,
            storage=self.storage,
        )

        # Pré-registra assets visuais no cache de mídia (sem geração nem reupload)
        now_iso = utc_now_iso()
        for asset in self.config.catalog.media_assets.values():
            self.storage.upsert_media_cache(
                asset_key=asset.asset_key,
                image_url=asset.image_url,
                meta_media_id=asset.meta_media_id,
                mime_type=asset.mime_type,
                view_once=asset.view_once,
                now_iso=now_iso,
            )

        self._total_inbound_messages = 0
        self._total_response_ms = 0.0
        self._response_count = 0
        self._orders_submitted = 0
        self._estimated_revenue_brl = 0.0
        self._spam_filtered_count = 0

    def verify_webhook_get(self, query: dict[str, str | None]) -> WebhookChallengeResult:
        return verify_webhook_challenge(query, self.config.meta.webhook_verify_token)

    def process_meta_webhook(
        self,
        payload_or_raw: dict[str, Any] | str | bytes,
        *,
        signature_header: str | None = None,
        verify_signature: bool = False,
        now: datetime | None = None,
    ) -> ProcessWebhookResult:
        if isinstance(payload_or_raw, (str, bytes)):
            raw_bytes = (
                payload_or_raw.encode("utf-8") if isinstance(payload_or_raw, str) else payload_or_raw
            )
            try:
                payload = json.loads(raw_bytes.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return ProcessWebhookResult(
                    accepted=False,
                    status_code=400,
                    error="JSON inválido no payload do webhook Meta.",
                )
        else:
            payload = payload_or_raw
            raw_bytes = json.dumps(payload_or_raw).encode("utf-8")

        if verify_signature:
            if not verify_webhook_signature(raw_bytes, signature_header, self.config.meta.app_secret):
                return ProcessWebhookResult(
                    accepted=False,
                    status_code=401,
                    error="Assinatura X-Hub-Signature-256 inválida.",
                )

        parsed_events = parse_meta_webhook_events(payload)
        summaries: list[ProcessedEventSummary] = []

        for event in parsed_events:
            event_now = now or parse_iso_datetime(event.timestamp_iso) or datetime.now(UTC)
            event_now_iso = utc_now_iso(event_now)

            if event.kind == "MESSAGE_STATUS":
                for code in event.error_codes:
                    action = MetaAntiBanGuardrail.classify_meta_error(code)
                    if action.pause_followup:
                        self.storage.cancel_pending_followups(
                            event.recipient_phone, action.classification, event_now_iso
                        )
                    self.storage.add_alert(
                        alert_id=f"alert-meta-status-{uuid.uuid4().hex[:8]}",
                        recipient=self.config.primary_handoff_vendor_id,
                        category="META_ANTI_BAN",
                        severity="WARNING",
                        title=f"[Webhook Status Meta {code}] {action.classification}",
                        body=(
                            f"Status={event.status} para {event.recipient_phone} "
                            f"(msg={event.message_id}): {action.recommended_action}"
                        ),
                        metadata={
                            "error_code": code,
                            "message_id": event.message_id,
                            "recipient_phone": event.recipient_phone,
                        },
                        created_at=event_now_iso,
                    )
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=event.recipient_phone,
                        action="STATUS_RECORDED",
                    )
                )
                continue

            if event.kind == "HUMAN_ECHO":
                state = self.coexistence.pause_from_human_echo(
                    event.customer_phone,
                    echo_message_id=event.message_id,
                    now=event_now,
                )
                lead = self.storage.get_or_create_lead(event.customer_phone, now=event_now)
                self.storage.append_message(
                    ConversationMessage(
                        id=event.message_id,
                        phone=lead.phone,
                        role="HUMAN_OPERATOR",
                        text=event.text,
                        timestamp=event_now_iso,
                        token_estimate=estimate_tokens(event.text),
                    )
                )
                self.storage.cancel_pending_followups(lead.phone, "HUMAN_ECHO_PAUSED", event_now_iso)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="HUMAN_ECHO_PAUSED",
                        coexistence_mode=state["mode"],  # type: ignore[arg-type]
                        funnel_status=lead.status_funil,
                    )
                )
                continue

            # Deduplicação persistente em SQLite contra retentativas da Meta
            if self.storage.is_webhook_processed(event.message_id):
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=event.customer_phone,
                        action="DUPLICATE_IGNORED",
                    )
                )
                continue
            self.storage.mark_webhook_processed(event.message_id, event.customer_phone, event_now_iso)

            self._total_inbound_messages += 1
            started = time.perf_counter()

            lead = self.storage.get_or_create_lead(
                event.customer_phone,
                name=event.customer_name,
                now=event_now,
                lead_source=event.referral_source,
            )

            # 1. LGPD Pré-processamento: Opt-out + Redação de PII sensível ANTES de salvar/logar
            is_opt_out, pii_scan = self.guardrails.check_inbound_lgpd(event.text)
            safe_text = pii_scan.redacted_text

            lead.last_inbound_at = event_now_iso
            lead.ultima_interacao = event_now_iso
            lead.etapa_followup = 0  # Reset da régua quando cliente volta a interagir
            lead.updated_at = event_now_iso
            self.storage.save_lead(lead)
            self.storage.cancel_pending_followups(lead.phone, "CUSTOMER_REPLIED", event_now_iso)

            self.storage.append_message(
                ConversationMessage(
                    id=event.message_id,
                    phone=lead.phone,
                    role="CUSTOMER",
                    text=safe_text,
                    message_type=event.raw_type,
                    timestamp=event_now_iso,
                    token_estimate=estimate_tokens(safe_text),
                )
            )
            try:
                self.meta_client.mark_message_as_read(event.message_id)
            except MetaAPIError as exc:
                logger.warning(
                    "Falha best-effort em mark_message_as_read(%s): %s", event.message_id, exc
                )

            # 1a. Opt-out imediato e permanente (LGPD)
            if is_opt_out:
                lead.opt_out = True
                lead.opt_out_at = event_now_iso
                lead.has_consent = False
                self.storage.cancel_pending_followups(lead.phone, "LGPD_OPT_OUT", event_now_iso)
                self.funnel_logger.transition(
                    lead,
                    to_status="OPT_OUT",
                    event_name="LGPD_OPT_OUT_CONFIRMED",
                    now=event_now,
                )
                reply = (
                    f"Tudo certo! Respeitamos sua preferência e você não receberá mais lembretes "
                    f"ou promoções do {self.config.brand_name}. Quando quiser pedir para retirada no balcão, é só chamar por aqui."
                )
                try:
                    self.meta_client.send_text_message(
                        lead.phone,
                        reply,
                        reply_to_message_id=event.message_id,
                        metadata={"opt_out": True},
                    )
                    self._append_ai_message(lead.phone, reply, event_now_iso)
                except MetaAPIError as exc:
                    self._handle_outbound_meta_error(
                        phone=lead.phone,
                        exc=exc,
                        now_iso=event_now_iso,
                        context_label="OPT_OUT_CONFIRMED",
                    )
                self._record_latency(started)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="OPT_OUT_CONFIRMED",
                        reply_text=reply,
                        funnel_status=lead.status_funil,
                        nivel_intencao=lead.nivel_intencao,
                    )
                )
                continue

            # 2. Coexistência / Human Takeover -> silêncio absoluto do bot
            coex = self.coexistence.should_bot_respond(lead.phone, event_now)
            if not coex.allowed:
                self._record_latency(started)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="IGNORED_PAUSED",
                        coexistence_mode=coex.mode,
                        funnel_status=lead.status_funil,
                        nivel_intencao=lead.nivel_intencao,
                    )
                )
                continue

            # 1b. Alerta LGPD caso cliente envie dado sensível (CPF/Cartão/RG)
            if pii_scan.has_sensitive_data:
                reply = (
                    f"Por segurança e conforme a LGPD, não coletamos nem armazenamos dados como "
                    f"{', '.join(pii_scan.detected_types)} pelo WhatsApp — seu pagamento ocorre "
                    f"exclusivamente na {self.config.commercial_rules.accepted_payment_methods_text}. "
                    f"Pode continuar me dizendo apenas seu pedido e horário de retirada!"
                )
                self._send_safe_reply(
                    lead=lead,
                    reply_text=reply,
                    reply_to_message_id=event.message_id,
                    now=event_now,
                )
                self._record_latency(started)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="LGPD_PII_BLOCKED",
                        coexistence_mode="AI_ACTIVE",
                        reply_text=reply,
                        funnel_status=lead.status_funil,
                        nivel_intencao=lead.nivel_intencao,
                    )
                )
                continue

            # 3. Filtro de Intenção (Sérios vs Curiosos vs Brincalhões/Spam)
            intent_cls = self.intent_filter.classify(safe_text, lead, self.config)
            lead.nivel_intencao = intent_cls.nivel_intencao
            self.storage.save_lead(lead)

            if intent_cls.nivel_intencao == "BRINCALHAO_SPAM":
                self._spam_filtered_count += 1
                self.funnel_logger.transition(
                    lead,
                    to_status="DESCARTADO_SPAM",
                    event_name="INTENT_FILTER_PRANK_SPAM",
                    nivel_intencao="BRINCALHAO_SPAM",
                    metadata={"reason": intent_cls.reason},
                    now=event_now,
                )
                reply = intent_cls.economical_reply or "Canal exclusivo para pedidos reais."
                self._send_safe_reply(
                    lead=lead,
                    reply_text=reply,
                    reply_to_message_id=event.message_id,
                    now=event_now,
                )
                self._record_latency(started)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="SPAM_OR_PRANK_FILTERED",
                        coexistence_mode="AI_ACTIVE",
                        reply_text=reply,
                        funnel_status=lead.status_funil,
                        nivel_intencao=lead.nivel_intencao,
                    )
                )
                continue

            # 4. Detecção determinística de gatilhos de transbordo humano (antes do fluxo normal)
            out_of_menu_attempts = int(lead.draft_state.get("out_of_menu_attempts", 0))
            handoff_check = detect_handoff_trigger(
                safe_text,
                out_of_menu_attempts=out_of_menu_attempts,
                vendor_names=[v.name for v in self.config.vendors.values()],
            )
            if handoff_check.should_handoff and handoff_check.primary_reason:
                if handoff_check.primary_reason == "NEGOTIATION_OUT_OF_SCOPE":
                    lead.objections.append("Solicitou desconto/condição comercial fora da alçada")
                    self.storage.save_lead(lead)

                handoff_res = self.handoff_manager.execute_handoff(
                    lead=lead,
                    reason=handoff_check.primary_reason,
                    secondary_reasons=handoff_check.secondary_reasons,
                    triggered_by=handoff_check.triggered_by or "RULE_HANDOFF",
                    sentiment_score=handoff_check.sentiment_score,
                    summary=f'Mensagem do cliente: "{safe_text}"',
                    reply_to_message_id=event.message_id,
                    is_critical_complaint=handoff_check.is_critical_complaint,
                    now=event_now,
                )
                self._record_latency(started)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="HANDOFF_TRIGGERED",
                        coexistence_mode="HUMAN_HANDOFF",
                        reply_text=handoff_res.customer_reply_text,
                        handoff_result=handoff_res,
                        funnel_status=lead.status_funil,
                        nivel_intencao=lead.nivel_intencao,
                    )
                )
                continue

            if intent_cls.nivel_intencao == "BAIXO" and intent_cls.economical_reply:
                self.funnel_logger.transition(
                    lead,
                    to_status="EM_ATENDIMENTO",
                    event_name="LOW_INTENT_ECONOMICAL_REPLY",
                    nivel_intencao="BAIXO",
                    now=event_now,
                )
                self._send_safe_reply(
                    lead=lead,
                    reply_text=intent_cls.economical_reply,
                    reply_to_message_id=event.message_id,
                    now=event_now,
                )
                self._record_latency(started)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="LOW_INTENT_REPLIED",
                        coexistence_mode="AI_ACTIVE",
                        reply_text=intent_cls.economical_reply,
                        funnel_status=lead.status_funil,
                        nivel_intencao=lead.nivel_intencao,
                    )
                )
                continue

            # 5. Fluxo da Vertical (ou Motor de IA enxuto com sumarização progressiva)
            turn_res = (
                self.vertical_handler.handle_inbound(
                    lead=lead,
                    text=safe_text,
                    message_id=event.message_id,
                    now=event_now,
                    governance=self.governance,
                )
                if self.vertical_handler is not None
                else VerticalTurnResult(handled=False)
            )

            if not turn_res.handled:
                ai_reply = self.ai_engine.generate_safe_reply(
                    lead=lead,
                    user_message=safe_text,
                    allowed_extra_prices=turn_res.allowed_extra_prices,
                )
                turn_res = VerticalTurnResult(
                    handled=True,
                    reply_text=ai_reply,
                    next_funnel_status="EM_ATENDIMENTO",
                )

            if turn_res.handoff_request is not None:
                req = turn_res.handoff_request
                handoff_res = self.handoff_manager.execute_handoff(
                    lead=lead,
                    reason=req.reason,
                    triggered_by=req.triggered_by,
                    summary=req.summary,
                    reply_to_message_id=event.message_id,
                    is_critical_complaint=req.is_critical_complaint,
                    now=event_now,
                )
                self._record_latency(started)
                summaries.append(
                    ProcessedEventSummary(
                        message_id=event.message_id,
                        customer_phone=lead.phone,
                        action="HANDOFF_TRIGGERED",
                        coexistence_mode="HUMAN_HANDOFF",
                        reply_text=handoff_res.customer_reply_text,
                        handoff_result=handoff_res,
                        funnel_status=lead.status_funil,
                        nivel_intencao=lead.nivel_intencao,
                    )
                )
                continue

            # 6. Validação determinística CDC/LGPD e Anti-Ban antes do envio
            sent_view_once_media = False
            reply_text = self._send_safe_reply(
                lead=lead,
                reply_text=turn_res.reply_text,
                reply_to_message_id=event.message_id,
                now=event_now,
                allowed_extra_prices=turn_res.allowed_extra_prices,
            )

            if turn_res.attach_catalog_media_key:
                asset = self.config.catalog.media_assets.get(turn_res.attach_catalog_media_key)
                if asset is not None:
                    media_auth = self.guardrails.authorize_outbound(
                        lead=lead, kind="CATALOG_IMAGE_VIEW_ONCE", now=event_now
                    )
                    if media_auth.allowed:
                        try:
                            self.meta_client.send_catalog_image_view_once(
                                lead.phone,
                                asset,
                                caption=asset.caption or asset.title,
                                storage=self.storage,
                                now_iso=event_now_iso,
                                metadata={"presentation": True},
                            )
                            self.guardrails.record_dispatch(
                                lead.phone, "CATALOG_IMAGE_VIEW_ONCE", event_now
                            )
                            sent_view_once_media = True
                        except MetaAPIError as exc:
                            self._handle_outbound_meta_error(
                                phone=lead.phone,
                                exc=exc,
                                now_iso=event_now_iso,
                                context_label=f"CATALOG_MEDIA:{asset.asset_key}",
                            )

            if turn_res.order_submitted:
                self._orders_submitted += 1
                self._estimated_revenue_brl = round(
                    self._estimated_revenue_brl + float(turn_res.order_submitted["total_brl"]), 2
                )

            next_status = turn_res.next_funnel_status or lead.status_funil
            if next_status == "NOVO":
                next_status = "EM_ATENDIMENTO"
            self.funnel_logger.transition(
                lead,
                to_status=next_status,
                event_name=f"INBOUND_{next_status}",
                nivel_intencao=lead.nivel_intencao,
                now=event_now,
            )

            # 7. Agenda Follow-up em 2 etapas se aplicável e comprime contexto se necessário
            if turn_res.schedule_followup and next_status != "CONVERTIDO":
                self.followup_scheduler.schedule_for_lead(lead, now=event_now)
            self.ai_engine.context_manager.compress_if_needed(lead)

            self._record_latency(started)
            summaries.append(
                ProcessedEventSummary(
                    message_id=event.message_id,
                    customer_phone=lead.phone,
                    action="AI_REPLIED",
                    coexistence_mode="AI_ACTIVE",
                    reply_text=reply_text,
                    order_submitted=turn_res.order_submitted,
                    funnel_status=lead.status_funil,
                    nivel_intencao=lead.nivel_intencao,
                    used_catalog_media_view_once=sent_view_once_media,
                )
            )

        return ProcessWebhookResult(accepted=True, status_code=200, events=summaries)

    def _handle_outbound_meta_error(
        self,
        *,
        phone: str,
        exc: MetaAPIError,
        now_iso: str,
        context_label: str,
    ) -> None:
        action = MetaAntiBanGuardrail.classify_meta_error(exc.code)
        logger.warning(
            "Erro Meta API %s em %s para %s (%s): %s",
            exc.code,
            context_label,
            phone,
            action.classification,
            exc,
        )
        if action.pause_followup:
            self.storage.cancel_pending_followups(phone, action.classification, now_iso)
        self.storage.add_alert(
            alert_id=f"alert-meta-out-{uuid.uuid4().hex[:8]}",
            recipient=self.config.primary_handoff_vendor_id,
            category="META_ANTI_BAN",
            severity="WARNING",
            title=f"[Meta API {exc.code}] {action.classification} ({context_label})",
            body=f"Falha ao enviar para {phone}: {exc} — {action.recommended_action}",
            metadata={"error_code": exc.code, "phone": phone, "context": context_label},
            created_at=now_iso,
        )

    def _send_safe_reply(
        self,
        *,
        lead: LeadRecord,
        reply_text: str,
        reply_to_message_id: str,
        now: datetime,
        allowed_extra_prices: set[float] | None = None,
    ) -> str:
        cdc_verdict = self.guardrails.validate_reply_text(
            reply_text,
            allowed_extra_prices=allowed_extra_prices,
        )
        final_text = reply_text
        if not cdc_verdict.allowed:
            if self.config.commercial_rules.fulfillment_mode == "PICKUP_ONLY":
                fulfillment_desc = "com retirada no balcão"
            else:
                fulfillment_desc = (
                    self.config.commercial_rules.extra_rules_summary[0]
                    if self.config.commercial_rules.extra_rules_summary
                    else self.config.commercial_rules.fulfillment_mode
                )
            final_text = (
                f"Aqui na *{self.config.brand_name}* atendemos exclusivamente {fulfillment_desc} "
                f"({self.config.commercial_rules.accepted_payment_methods_text}) pelos preços oficiais do cardápio."
            )

        auth = self.guardrails.authorize_outbound(
            lead=lead, kind="INBOUND_REPLY", now=now
        )
        if not auth.allowed:
            return final_text

        now_iso = utc_now_iso(now)
        try:
            self.meta_client.send_text_message(
                lead.phone,
                final_text,
                reply_to_message_id=reply_to_message_id,
            )
        except MetaAPIError as exc:
            self._handle_outbound_meta_error(
                phone=lead.phone,
                exc=exc,
                now_iso=now_iso,
                context_label="INBOUND_REPLY",
            )
            return final_text

        self.guardrails.record_dispatch(lead.phone, "INBOUND_REPLY", now)
        lead.last_outbound_at = now_iso
        self.storage.save_lead(lead)
        self._append_ai_message(lead.phone, final_text, now_iso)
        return final_text

    def _append_ai_message(self, phone: str, text: str, timestamp_iso: str) -> None:
        self.storage.append_message(
            ConversationMessage(
                id=f"ai-{uuid.uuid4().hex[:10]}",
                phone=phone,
                role="AI",
                text=text,
                timestamp=timestamp_iso,
                token_estimate=estimate_tokens(text),
            )
        )

    def simulate_inbound_text(
        self,
        *,
        from_phone: str,
        text: str,
        customer_name: str | None = None,
        message_id: str | None = None,
        now: datetime | None = None,
        referral_source: str | None = None,
    ) -> ProcessedEventSummary:
        now_dt = now or datetime.now(UTC)
        now_utc = now_dt if now_dt.tzinfo else now_dt.replace(tzinfo=UTC)
        msg_id = message_id or f"wamid.sim.{normalize_phone(from_phone)}.{int(now_utc.timestamp() * 1000)}.{uuid.uuid4().hex[:6]}"
        msg_obj: dict[str, Any] = {
            "from": from_phone,
            "id": msg_id,
            "timestamp": str(int(now_utc.timestamp())),
            "type": "text",
            "text": {"body": text},
        }
        if referral_source:
            msg_obj["referral"] = {"source_type": referral_source}

        value_obj: dict[str, Any] = {
            "messaging_product": "whatsapp",
            "metadata": {
                "display_phone_number": self.config.whatsapp_display_number,
                "phone_number_id": self.config.meta.phone_number_id,
            },
            "messages": [msg_obj],
        }
        if customer_name:
            value_obj["contacts"] = [
                {"wa_id": from_phone, "profile": {"name": customer_name}}
            ]

        payload = {
            "object": "whatsapp_business_account",
            "entry": [
                {
                    "id": self.config.meta.waba_id,
                    "changes": [{"field": "messages", "value": value_obj}],
                }
            ],
        }
        res = self.process_meta_webhook(payload, now=now_utc)
        return res.events[0]

    def simulate_human_business_app_echo(
        self,
        *,
        to_customer_phone: str,
        text: str,
        message_id: str | None = None,
        now: datetime | None = None,
    ) -> ProcessedEventSummary:
        now_dt = now or datetime.now(UTC)
        now_utc = now_dt if now_dt.tzinfo else now_dt.replace(tzinfo=UTC)
        msg_id = message_id or f"wamid.echo.{normalize_phone(to_customer_phone)}.{int(now_utc.timestamp() * 1000)}"
        payload = {
            "object": "whatsapp_business_account",
            "entry": [
                {
                    "id": self.config.meta.waba_id,
                    "changes": [
                        {
                            "field": "smb_message_echoes",
                            "value": {
                                "messaging_product": "whatsapp",
                                "metadata": {
                                    "display_phone_number": self.config.whatsapp_display_number,
                                    "phone_number_id": self.config.meta.phone_number_id,
                                },
                                "message_echoes": [
                                    {
                                        "from": self.config.whatsapp_display_number.replace("+", ""),
                                        "to": to_customer_phone,
                                        "id": msg_id,
                                        "timestamp": str(int(now_utc.timestamp())),
                                        "type": "text",
                                        "text": {"body": text},
                                    }
                                ],
                            },
                        }
                    ],
                }
            ],
        }
        res = self.process_meta_webhook(payload, now=now_utc)
        return res.events[0]

    def run_followup_tick(self, now: datetime | None = None) -> FollowUpRunReport:
        return self.followup_scheduler.process_due_followups(now=now)

    def resume_conversation(
        self, customer_phone: str, resumed_by: str, now: datetime | None = None
    ) -> dict[str, str | None]:
        return self.coexistence.resume_ai(customer_phone, resumed_by=resumed_by, now=now)

    def get_metrics_snapshot(self) -> dict[str, Any]:
        leads = self.storage.list_leads()
        handoffs = self.storage.list_handoff_logs()
        handoff_phones = {h["phone"] for h in handoffs}
        echo_phones = {
            s["phone"]
            for s in self.coexistence.list_paused_states()
            if s["mode"] == "HUMAN_ECHO_PAUSED"
        }
        ai_resolved = sum(
            1
            for lead in leads
            if lead.phone not in handoff_phones and lead.phone not in echo_phones
        )
        handoffs_by_reason: dict[str, int] = {
            "COMPLAINT": 0,
            "OUT_OF_MENU": 0,
            "ORDER_ISSUE": 0,
            "REQUESTED_HUMAN": 0,
            "NEGOTIATION_OUT_OF_SCOPE": 0,
            "CLOSING_READY": 0,
            "YUNES_FAILURE": 0,
        }
        for h in handoffs:
            handoffs_by_reason[h["reason"]] = handoffs_by_reason.get(h["reason"], 0) + 1

        opt_out_count = sum(1 for lead in leads if lead.opt_out)
        avg_resp_ms = (
            round(self._total_response_ms / self._response_count, 2)
            if self._response_count > 0
            else 0.0
        )

        return {
            "total_inbound_messages": self._total_inbound_messages,
            "total_customer_conversations": len(leads),
            "orders_submitted": self._orders_submitted,
            "estimated_revenue_brl": self._estimated_revenue_brl,
            "average_ticket_brl": (
                round(self._estimated_revenue_brl / self._orders_submitted, 2)
                if self._orders_submitted > 0
                else 0.0
            ),
            "ai_resolved_conversations": ai_resolved,
            "handoff_count": len(handoffs),
            "handoffs_by_reason": handoffs_by_reason,
            "echo_pauses_count": self.coexistence.get_echo_pauses_count(),
            "spam_filtered_count": self._spam_filtered_count,
            "outbound_sent_count": self.outbound_campaigns.sent_count,
            "outbound_blocked_count": self.outbound_campaigns.blocked_count,
            "opt_out_count": opt_out_count,
            "average_response_time_ms": avg_resp_ms,
            "funnel_breakdown": self.funnel_logger.funnel_breakdown(),
            "ai_token_metrics": {
                "llm_calls": self.ai_engine.metrics.llm_calls,
                "prompt_tokens_estimated": self.ai_engine.metrics.total_prompt_tokens_estimated,
                "tokens_saved_by_compression": self.ai_engine.metrics.total_tokens_saved_by_compression,
                "guardrail_blocks": self.ai_engine.metrics.guardrail_blocks,
            },
        }

    def _record_latency(self, started: float) -> None:
        self._total_response_ms += (time.perf_counter() - started) * 1000.0
        self._response_count += 1
