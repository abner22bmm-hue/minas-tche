"""Gestor de Transbordo Humano (Handoff): pausa imediata (human_takeover=True), vCard oficial e Resumo Executivo."""

from __future__ import annotations

import logging
import re
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Literal

from rov_core.coexistence import CoexistenceManager
from rov_core.config import VendorContact, VerticalConfig
from rov_core.meta_client import (
    MetaAPIError,
    MetaWhatsAppClient,
    VCardContact,
    sanitize_template_param_text,
)
from rov_core.persistence import (
    ConversationMessage,
    FunnelLogger,
    LeadRecord,
    SQLiteStorage,
    utc_now_iso,
)
from rov_core.phone import format_e164, normalize_text_for_matching

logger = logging.getLogger(__name__)

HandoffReason = Literal[
    "COMPLAINT",
    "OUT_OF_MENU",
    "ORDER_ISSUE",
    "REQUESTED_HUMAN",
    "NEGOTIATION_OUT_OF_SCOPE",
    "CLOSING_READY",
    "YUNES_FAILURE",
]


@dataclass(slots=True)
class HandoffDetectionResult:
    should_handoff: bool
    primary_reason: HandoffReason | None = None
    secondary_reasons: list[HandoffReason] = field(default_factory=list)
    triggered_by: str | None = None
    sentiment_score: float = 0.0
    is_critical_complaint: bool = False


@dataclass(slots=True)
class ExecutiveHandoffSummary:
    nome: str
    telefone: str
    produtos_interesse: str
    objecoes_levantadas: list[str]
    urgencia: Literal["CRÍTICA", "ALTA", "MÉDIA", "BAIXA"]
    proximo_passo_sugerido: str
    motivo_repasse: HandoffReason

    def format_whatsapp_text(self, brand_name: str, handoff_id: str) -> str:
        objections_text = (
            "; ".join(self.objecoes_levantadas)
            if self.objecoes_levantadas
            else "Nenhuma objeção registrada"
        )
        return (
            f"*[HANDOFF {handoff_id}] Novo Transbordo — {brand_name}*\n"
            f"• *Nome:* {self.nome} ({self.telefone})\n"
            f"• *Produtos/Interesse exato:* {self.produtos_interesse}\n"
            f"• *Objeções levantadas:* {objections_text}\n"
            f"• *Urgência:* {self.urgencia}\n"
            f"• *Motivo:* {self.motivo_repasse}\n"
            f"• *Próximo passo sugerido:* {self.proximo_passo_sugerido}"
        )


@dataclass(slots=True)
class HandoffExecutionResult:
    handoff_id: str
    reason: HandoffReason
    customer_reply_text: str
    executive_summary: ExecutiveHandoffSummary
    vcard_sent_to: list[str]
    summary_sent_to: list[str]
    delivery_errors: list[str] = field(default_factory=list)
    fallback_templates_sent_to: list[str] = field(default_factory=list)


_REQUESTED_HUMAN_PATTERNS = [
    re.compile(r"\bfalar com\b.*\b(atendente|humano|pessoa|gerente|alguem|responsavel|vendedor|consultor)\b"),
    re.compile(r"\bquero\b.*\b(atendente|humano|uma pessoa|gerente|vendedor|consultor)\b"),
    re.compile(r"\bpassa (para|pra)\b.*\b(atendente|humano|gerente|pessoa|vendedor|consultor)\b"),
    re.compile(r"\bchama (o |a )?(gerente|atendente|vendedor|responsavel)\b"),
    re.compile(r"\bnao quero\b.*\b(robo|bot|ia|maquina|automatico)\b"),
    re.compile(r"\batendimento humano\b"),
    re.compile(r"\bme transfere\b"),
]

_ORDER_ISSUE_PATTERNS = [
    re.compile(r"\b(meu )?pedido\b.*\b(atrasad|atrasou|demorando|veio errad|errad|fri[oa]|faltando|trocad)\b"),
    re.compile(r"\b(o |a )?(produto|item|pizza|entrega)\b.*\b(veio|chegou|estava|ta)\b.*\b(fri[oa]|errad|queimad|crua|faltando|trocad|defeit)\b"),
    re.compile(r"\bcade (o |a )?(meu pedido|minha compra|meu item|minha pizza|meu refrigerante)\b"),
    re.compile(r"\bfaz \d+\s*(hora|horas|minuto|minutos)\b.*\b(pedi|esperando|nada|atras|cade)\b"),
    re.compile(r"\bveio faltando\b"),
    re.compile(r"\bitem errado\b|\bpedido errado\b|\berraram\b.*\bpedido\b|\bfaltou a borda\b|\bcobraram errado\b"),
    re.compile(r"\bfaltou (o|a) \b"),
]

_COMPLAINT_PATTERNS = [
    re.compile(r"\bdemora absurda\b|\babsurdo\b|\blixo\b|\bpessim[oa]\b|\bhorrivel\b|\bvergonha\b"),
    re.compile(r"\bfalta de respeito\b|\bdescaso\b|\breclamacao\b|\breclamar\b|\bindignad[oa]\b|\birritad[oa]\b"),
    re.compile(r"\bnunca mais (compro|volto|peco)\b|\bperderam um cliente\b|\bprocon\b|\bporcaria\b"),
    re.compile(r"\bbosta\b|\bmerda\b|\bpalhacada\b|\bridicul[oa]\b|\bincompetente\b|\bpior atendimento\b"),
]

_NEGOTIATION_PATTERNS = [
    re.compile(r"\b(desconto|faz mais barato|preco especial|abaixa o preco|condicao especial|parceria corporativa)\b"),
    re.compile(r"\b(faturar|nota fiscal empresa|boleto empresarial|prazo de pagamento)\b"),
]

_OUT_OF_MENU_SPECIAL_PATTERNS = [
    re.compile(r"\b(evento|festa|aniversario|confraternizacao)\b.*\b(\d+|pessoas|convidados|itens|unidades|pizzas)\b"),
    re.compile(r"\b(sem gluten|massa integral|vegana especial|fora do cardapio|pedido especial|encomenda especial|personalizad[oa] diferente)\b"),
]


def _compute_negative_sentiment_score(raw_text: str, normalized: str) -> float:
    score = 0.0
    for pat in _COMPLAINT_PATTERNS:
        if pat.search(normalized):
            score -= 0.45
    for pat in _ORDER_ISSUE_PATTERNS:
        if pat.search(normalized):
            score -= 0.30

    letters = re.sub(r"[^a-zA-ZÀ-ÿ]", "", raw_text)
    if len(letters) >= 16:
        upper_count = len(re.sub(r"[^A-ZÀ-Ý]", "", letters))
        upper_ratio = upper_count / len(letters)
        has_neg_cue = bool(
            re.search(
                r"\b(demora|nada|cade|errad|fri[oa]|absurdo|gerente|atendente|pedido|hora|pessimo|lixo)\b",
                normalized,
            )
            or re.search(r"!!+", raw_text)
        )
        if upper_ratio >= 0.7 and has_neg_cue:
            score -= 0.45

    if raw_text.count("!") >= 2 and score < 0:
        score -= 0.15

    return max(-1.0, round(score, 2))


def detect_handoff_trigger(
    raw_text: str,
    *,
    out_of_menu_attempts: int = 0,
    vendor_names: list[str] | None = None,
) -> HandoffDetectionResult:
    normalized = normalize_text_for_matching(raw_text)
    matched: list[HandoffReason] = []
    sentiment_score = _compute_negative_sentiment_score(raw_text, normalized)

    requested_human = any(p.search(normalized) for p in _REQUESTED_HUMAN_PATTERNS)
    if not requested_human and vendor_names:
        escaped_names = "|".join(re.escape(normalize_text_for_matching(n)) for n in vendor_names if n)
        if escaped_names and re.search(
            rf"\b(falar com|chama|passa (?:para|pra))\b.*\b({escaped_names})\b", normalized
        ):
            requested_human = True
    if requested_human:
        matched.append("REQUESTED_HUMAN")

    order_issue = any(p.search(normalized) for p in _ORDER_ISSUE_PATTERNS)
    if order_issue:
        matched.append("ORDER_ISSUE")

    explicit_complaint = any(p.search(normalized) for p in _COMPLAINT_PATTERNS)
    if explicit_complaint or sentiment_score <= -0.45:
        matched.append("COMPLAINT")

    negotiation = any(p.search(normalized) for p in _NEGOTIATION_PATTERNS)
    if negotiation and "COMPLAINT" not in matched and "ORDER_ISSUE" not in matched:
        matched.append("NEGOTIATION_OUT_OF_SCOPE")

    out_of_menu = any(p.search(normalized) for p in _OUT_OF_MENU_SPECIAL_PATTERNS) or out_of_menu_attempts >= 2
    if out_of_menu and not requested_human and not order_issue and not explicit_complaint:
        matched.append("OUT_OF_MENU")

    if not matched:
        return HandoffDetectionResult(
            should_handoff=False,
            sentiment_score=sentiment_score,
        )

    priority: list[tuple[HandoffReason, str]] = [
        ("COMPLAINT", "SENTIMENT_HEURISTIC"),
        ("ORDER_ISSUE", "RULE_ORDER_ISSUE"),
        ("NEGOTIATION_OUT_OF_SCOPE", "RULE_NEGOTIATION_OUT_OF_SCOPE"),
        ("OUT_OF_MENU", "RULE_OUT_OF_MENU"),
        ("REQUESTED_HUMAN", "RULE_REQUESTED_HUMAN"),
    ]
    primary_reason: HandoffReason = matched[0]
    triggered_by = "RULE_HANDOFF"
    for candidate, trig in priority:
        if candidate in matched:
            primary_reason = candidate
            triggered_by = trig
            break

    secondary = [r for r in dict.fromkeys(matched) if r != primary_reason]
    is_critical = primary_reason == "COMPLAINT" or "COMPLAINT" in matched or sentiment_score <= -0.6

    return HandoffDetectionResult(
        should_handoff=True,
        primary_reason=primary_reason,
        secondary_reasons=secondary,
        triggered_by=triggered_by,
        sentiment_score=sentiment_score,
        is_critical_complaint=is_critical,
    )


class HandoffManager:
    """Executa transbordo humano com persistência, pausa imediata, vCard oficial e resumo executivo resiliente."""

    def __init__(
        self,
        *,
        config: VerticalConfig,
        storage: SQLiteStorage,
        funnel_logger: FunnelLogger,
        coexistence: CoexistenceManager,
        meta_client: MetaWhatsAppClient,
    ) -> None:
        self.config = config
        self.storage = storage
        self.funnel_logger = funnel_logger
        self.coexistence = coexistence
        self.meta_client = meta_client

    def execute_handoff(
        self,
        *,
        lead: LeadRecord,
        reason: HandoffReason,
        triggered_by: str,
        summary: str,
        secondary_reasons: list[HandoffReason] | None = None,
        sentiment_score: float = 0.0,
        reply_to_message_id: str | None = None,
        is_critical_complaint: bool = False,
        now: datetime | None = None,
    ) -> HandoffExecutionResult:
        now_dt = now or datetime.now(UTC)
        now_iso = utc_now_iso(now_dt)
        handoff_id = f"hoff-{uuid.uuid4().hex[:8]}"

        # 1. Pausa imediata da automação (human_takeover = True) e cancelamento de follow-ups
        lead.human_takeover = True
        lead.handoff_realizado = True
        lead.updated_at = now_iso
        self.storage.save_lead(lead)
        self.storage.cancel_pending_followups(lead.phone, f"HANDOFF_{reason}", now_iso)
        self.coexistence.pause_for_handoff(
            lead.phone,
            handoff_id=handoff_id,
            reason=reason,
            now=now_dt,
        )
        self.funnel_logger.transition(
            lead,
            to_status="TRANSBORDO_HUMANO",
            event_name=f"HANDOFF_{reason}",
            metadata={"handoff_id": handoff_id, "triggered_by": triggered_by},
            now=now_dt,
        )

        delivery_errors: list[str] = []

        # 2. Mensagem empática para o cliente no mesmo WhatsApp (resiliente a falha pontual de API)
        customer_reply = self._build_customer_reply(reason, lead.name)
        try:
            self.meta_client.send_text_message(
                lead.phone,
                customer_reply,
                reply_to_message_id=reply_to_message_id,
                metadata={"handoff_id": handoff_id, "reason": reason},
            )
            self.storage.append_message(
                ConversationMessage(
                    id=f"ai-{handoff_id}",
                    phone=lead.phone,
                    role="AI",
                    text=customer_reply,
                    timestamp=now_iso,
                )
            )
        except MetaAPIError as exc:
            err_msg = f"customer_reply({lead.phone}): Meta {exc.code} - {exc}"
            logger.warning("Falha ao enviar confirmação de handoff ao cliente: %s", err_msg)
            delivery_errors.append(err_msg)

        # 3. Constrói vCard + Resumo Executivo estruturado
        exec_summary = self._build_executive_summary(
            lead=lead,
            reason=reason,
            summary=summary,
            is_critical=is_critical_complaint,
        )
        vcard = VCardContact(
            full_name=lead.name or f"Lead {format_e164(lead.phone)}",
            phone=lead.phone,
            organization=f"{self.config.brand_name} (Lead WhatsApp)",
            note=f"Handoff {handoff_id} - {reason}",
        )

        # 4. Dispara vCard + Resumo Executivo no WhatsApp do vendedor/proprietário
        recipients = self._resolve_vendor_recipients(reason, is_critical_complaint)
        vcard_sent_to: list[str] = []
        summary_sent_to: list[str] = []
        fallback_templates_sent_to: list[str] = []
        formatted_summary = exec_summary.format_whatsapp_text(self.config.brand_name, handoff_id)
        handoff_tpl = (self.config.meta.handoff_alert_template_name or "").strip()

        for vendor in recipients:
            sent_fallback_for_vendor = False

            try:
                self.meta_client.send_vcard_contact(
                    vendor.whatsapp_phone,
                    vcard,
                    metadata={"handoff_id": handoff_id, "vendor_id": vendor.id, "kind": "HANDOFF_VCARD"},
                )
                vcard_sent_to.append(vendor.whatsapp_phone)
            except MetaAPIError as exc:
                err_msg = f"vendor_vcard({vendor.whatsapp_phone}): Meta {exc.code} - {exc}"
                logger.warning("Falha no envio do vCard ao vendedor: %s", err_msg)
                delivery_errors.append(err_msg)
                if exc.code == 131047 and not sent_fallback_for_vendor:
                    sent_fallback_for_vendor = self._try_send_vendor_template_fallback(
                        vendor=vendor,
                        handoff_id=handoff_id,
                        reason=reason,
                        exec_summary=exec_summary,
                        handoff_tpl=handoff_tpl,
                        formatted_summary=formatted_summary,
                        fallback_templates_sent_to=fallback_templates_sent_to,
                        delivery_errors=delivery_errors,
                    )

            try:
                self.meta_client.send_text_message(
                    vendor.whatsapp_phone,
                    formatted_summary,
                    metadata={"handoff_id": handoff_id, "vendor_id": vendor.id, "kind": "HANDOFF_SUMMARY"},
                )
                summary_sent_to.append(vendor.whatsapp_phone)
            except MetaAPIError as exc:
                err_msg = f"vendor_summary({vendor.whatsapp_phone}): Meta {exc.code} - {exc}"
                logger.warning("Falha no envio do resumo executivo ao vendedor: %s", err_msg)
                delivery_errors.append(err_msg)
                if exc.code == 131047 and not sent_fallback_for_vendor:
                    sent_fallback_for_vendor = self._try_send_vendor_template_fallback(
                        vendor=vendor,
                        handoff_id=handoff_id,
                        reason=reason,
                        exec_summary=exec_summary,
                        handoff_tpl=handoff_tpl,
                        formatted_summary=formatted_summary,
                        fallback_templates_sent_to=fallback_templates_sent_to,
                        delivery_errors=delivery_errors,
                    )

            self.storage.add_alert(
                alert_id=f"alert-{uuid.uuid4().hex[:8]}",
                recipient=vendor.id,
                category="COMPLAINT_CRITICAL" if (reason == "COMPLAINT" or is_critical_complaint) else "HANDOFF_ESCALATION",
                severity="CRITICAL" if reason in ("COMPLAINT", "ORDER_ISSUE", "YUNES_FAILURE") else "WARNING",
                title=f"[Handoff {reason}] {exec_summary.nome}",
                body=formatted_summary,
                metadata={
                    "handoff_id": handoff_id,
                    "phone": lead.phone,
                    "reason": reason,
                    "delivery_errors": list(delivery_errors),
                },
                created_at=now_iso,
            )

        # 5. Grava log completo no SQLite independente de falha de rede
        self.storage.insert_handoff_log(
            handoff_id=handoff_id,
            phone=lead.phone,
            customer_name=lead.name,
            reason=reason,
            secondary_reasons=list(secondary_reasons or []),
            triggered_by=triggered_by,
            sentiment_score=sentiment_score,
            summary=summary,
            executive_summary={
                "nome": exec_summary.nome,
                "telefone": exec_summary.telefone,
                "produtos_interesse": exec_summary.produtos_interesse,
                "objecoes_levantadas": exec_summary.objecoes_levantadas,
                "urgencia": exec_summary.urgencia,
                "proximo_passo_sugerido": exec_summary.proximo_passo_sugerido,
                "motivo_repasse": exec_summary.motivo_repasse,
                "delivery_errors": delivery_errors,
                "fallback_templates_sent_to": fallback_templates_sent_to,
            },
            vcard_payload=vcard.to_vcf(),
            vendor_phone=recipients[0].whatsapp_phone if recipients else "",
            created_at=now_iso,
        )

        return HandoffExecutionResult(
            handoff_id=handoff_id,
            reason=reason,
            customer_reply_text=customer_reply,
            executive_summary=exec_summary,
            vcard_sent_to=vcard_sent_to,
            summary_sent_to=summary_sent_to,
            delivery_errors=delivery_errors,
            fallback_templates_sent_to=fallback_templates_sent_to,
        )

    def _try_send_vendor_template_fallback(
        self,
        *,
        vendor: VendorContact,
        handoff_id: str,
        reason: HandoffReason,
        exec_summary: ExecutiveHandoffSummary,
        handoff_tpl: str,
        formatted_summary: str,
        fallback_templates_sent_to: list[str],
        delivery_errors: list[str],
    ) -> bool:
        if not handoff_tpl or "[PREENCHER" in handoff_tpl:
            return False
        components = [
            {
                "type": "body",
                "parameters": [
                    {"type": "text", "text": sanitize_template_param_text(exec_summary.nome)},
                    {"type": "text", "text": sanitize_template_param_text(exec_summary.telefone)},
                    {
                        "type": "text",
                        "text": sanitize_template_param_text(exec_summary.produtos_interesse),
                    },
                    {"type": "text", "text": sanitize_template_param_text(exec_summary.urgencia)},
                ],
            }
        ]
        try:
            self.meta_client.send_template_message(
                vendor.whatsapp_phone,
                handoff_tpl,
                self.config.followup.template_language_code,
                components,
                rendered_preview_text=formatted_summary,
                metadata={
                    "handoff_id": handoff_id,
                    "vendor_id": vendor.id,
                    "reason": reason,
                    "kind": "HANDOFF_TEMPLATE_FALLBACK_131047",
                },
            )
            fallback_templates_sent_to.append(vendor.whatsapp_phone)
            return True
        except MetaAPIError as tpl_exc:
            tpl_err = (
                f"vendor_template_fallback({vendor.whatsapp_phone}): "
                f"Meta {tpl_exc.code} - {tpl_exc}"
            )
            logger.warning("Falha no fallback template 131047 ao vendedor: %s", tpl_err)
            delivery_errors.append(tpl_err)
            return False

    def _resolve_vendor_recipients(
        self, reason: HandoffReason, is_critical: bool
    ) -> list[VendorContact]:
        primary = self.config.get_primary_vendor()
        recipients = [primary]
        if reason in ("COMPLAINT", "YUNES_FAILURE") or is_critical:
            for esc in self.config.get_escalation_vendors():
                if esc.id != primary.id:
                    recipients.append(esc)
        return recipients

    def _build_executive_summary(
        self,
        *,
        lead: LeadRecord,
        reason: HandoffReason,
        summary: str,
        is_critical: bool,
    ) -> ExecutiveHandoffSummary:
        nome = lead.name or "Cliente sem nome no perfil"
        telefone = format_e164(lead.phone)

        interests: list[str] = []
        order_summary = lead.draft_state.get("order_summary") or lead.draft_state.get("pizzas_summary")
        if order_summary:
            interests.append(str(order_summary))
        elif lead.interested_products:
            interests.append(", ".join(lead.interested_products))
        if lead.draft_state.get("pickup_time"):
            interests.append(f"Agendamento/Retirada prevista: {lead.draft_state['pickup_time']}")
        produtos_interesse = " | ".join(interests) if interests else summary

        urgency: Literal["CRÍTICA", "ALTA", "MÉDIA", "BAIXA"]
        if reason in ("COMPLAINT", "YUNES_FAILURE", "ORDER_ISSUE") or is_critical:
            urgency = "CRÍTICA"
        elif reason in ("CLOSING_READY", "NEGOTIATION_OUT_OF_SCOPE") or lead.nivel_intencao == "ALTO":
            urgency = "ALTA"
        else:
            urgency = "MÉDIA"

        next_steps: dict[HandoffReason, str] = {
            "COMPLAINT": "Acolher o cliente imediatamente no WhatsApp Business App e oferecer tratativa prioritária.",
            "ORDER_ISSUE": "Conferir status do pedido no sistema/operação e responder o cliente com posição imediata.",
            "YUNES_FAILURE": "Registrar manualmente o pedido confirmado no sistema PDV e enviar código ao cliente.",
            "OUT_OF_MENU": "Avaliar viabilidade da solicitação especial e informar valor e disponibilidade ao cliente.",
            "NEGOTIATION_OUT_OF_SCOPE": "Avaliar solicitação comercial/desconto dentro da alçada de gestão e retornar proposta.",
            "CLOSING_READY": "Finalizar detalhes de fechamento/reserva com o cliente no mesmo WhatsApp.",
            "REQUESTED_HUMAN": "Assumir a conversa pelo WhatsApp Business App a partir do histórico salvo.",
        }

        return ExecutiveHandoffSummary(
            nome=nome,
            telefone=telefone,
            produtos_interesse=produtos_interesse,
            objecoes_levantadas=list(dict.fromkeys(lead.objections)),
            urgencia=urgency,
            proximo_passo_sugerido=next_steps[reason],
            motivo_repasse=reason,
        )

    def _build_customer_reply(self, reason: HandoffReason, customer_name: str | None) -> str:
        prefix = f"{customer_name}, " if customer_name else ""
        if reason == "COMPLAINT":
            return (
                f"{prefix}sinto muito mesmo pelo transtorno com a sua experiência na {self.config.brand_name}. "
                "Entendo totalmente a sua chateação e já acionei um responsável da nossa equipe para "
                "atender você pessoalmente por aqui mesmo, neste mesmo WhatsApp, com prioridade."
            )
        if reason in ("ORDER_ISSUE", "YUNES_FAILURE"):
            return (
                f"{prefix}peço desculpas pelo ocorrido com o seu pedido. "
                "Já encaminhei os detalhes para a nossa equipe verificar imediatamente e "
                "continuar o atendimento com você aqui mesmo neste número."
            )
        if reason in ("OUT_OF_MENU", "NEGOTIATION_OUT_OF_SCOPE"):
            return (
                f"{prefix}como essa solicitação exige avaliação direta da nossa equipe, "
                "já passei o resumo e seu contato para um responsável conversar com você aqui mesmo neste WhatsApp."
            )
        if reason == "CLOSING_READY":
            return (
                f"{prefix}excelente! Já encaminhei seus dados e o resumo do seu pedido para um atendente "
                "finalizar os últimos detalhes com você aqui mesmo neste WhatsApp."
            )
        return (
            f"{prefix}combinado! Já avisei um atendente da nossa equipe para continuar seu "
            "atendimento aqui mesmo neste WhatsApp. Em instantes alguém da casa assume a conversa."
        )
