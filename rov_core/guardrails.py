"""Guardrails determinísticos obrigatórios: LGPD, CDC (Código de Defesa do Consumidor) e Meta Anti-Ban."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Literal

from rov_core.config import VerticalConfig
from rov_core.persistence import LeadRecord, SQLiteStorage, parse_iso_datetime, utc_now_iso
from rov_core.phone import normalize_text_for_matching

OutboundKind = Literal[
    "INBOUND_REPLY",
    "CATALOG_IMAGE_VIEW_ONCE",
    "FOLLOWUP_STAGE1",
    "FOLLOWUP_STAGE2_TEMPLATE",
    "OUTBOUND_TEMPLATE",
    "HANDOFF_INTERNAL",
]


@dataclass(slots=True)
class PIIScanResult:
    has_sensitive_data: bool
    detected_types: list[str]
    redacted_text: str


@dataclass(slots=True)
class GuardrailVerdict:
    allowed: bool
    reason_code: str | None = None
    violations: list[str] = field(default_factory=list)


@dataclass(slots=True)
class MetaErrorAction:
    code: int
    classification: str
    retryable: bool
    recommended_action: str
    pause_followup: bool = False
    block_template: bool = False


def _passes_luhn(digits: str) -> bool:
    if len(digits) < 13 or len(digits) > 19 or not digits.isdigit():
        return False
    total = 0
    reverse_digits = digits[::-1]
    for idx, ch in enumerate(reverse_digits):
        n = int(ch)
        if idx % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


class LGPDGuardrail:
    """Travas determinísticas de LGPD: opt-out imediato (sem falso positivo) e não coleta de PII."""

    _EXACT_OPT_OUT_RE = re.compile(
        r"^(parar|pare|sair|stop|descadastrar|remover|cancelar mensagens|parar mensagens|"
        r"nao quero mais mensagens|nao quero receber mensagens)$"
    )
    _PHRASE_OPT_OUT_RE = re.compile(
        r"\b(parar de receber|para de mandar mensag(?:em|ens)|parar de mandar mensag(?:em|ens)|"
        r"nao quero receber|nao quero mais receber|nao me mande mais|nao mande mais mensag(?:em|ens)|"
        r"cancelar notificacoes|remover meu numero|sair da lista|me descadastre|me tire da lista)\b"
    )

    _FORMATTED_CPF_RE = re.compile(r"\b\d{3}\.\d{3}\.\d{3}-\d{2}\b")
    _LABELED_CPF_RE = re.compile(
        r"\b(?:cpf(?:\s*(?:e|é|eh|:|n[uú]mero|n[ºo°]?))?\s*)(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b",
        re.IGNORECASE,
    )
    _LABELED_DOC_RE = re.compile(
        r"\b(?:rg|cnh|passaporte|t[ií]tulo de eleitor|comprovante de renda)\s*"
        r"(?:e|é|eh|:|n[uú]mero|n[ºo°]?)?\s*([A-Za-z0-9.-]{5,20})\b",
        re.IGNORECASE,
    )
    _CVV_RE = re.compile(
        r"\b(?:cvv|c[oó]digo de seguran[cç]a|cod\.?\s*seguran[cç]a)\s*(?:e|é|eh|:)?\s*(\d{3,4})\b",
        re.IGNORECASE,
    )
    _CARD_CANDIDATE_RE = re.compile(r"\b(?:\d[ -]*?){13,19}\b")

    @classmethod
    def is_opt_out_command(cls, raw_text: str) -> bool:
        normalized = re.sub(r"[.!,?]+$", "", normalize_text_for_matching(raw_text)).strip()
        if not normalized:
            return False
        if cls._EXACT_OPT_OUT_RE.match(normalized):
            return True
        if cls._PHRASE_OPT_OUT_RE.search(normalized):
            return True
        return False

    @classmethod
    def scan_and_redact_pii(cls, raw_text: str) -> PIIScanResult:
        if not raw_text:
            return PIIScanResult(has_sensitive_data=False, detected_types=[], redacted_text="")

        detected: list[str] = []
        redacted = raw_text

        if cls._FORMATTED_CPF_RE.search(redacted):
            detected.append("CPF")
            redacted = cls._FORMATTED_CPF_RE.sub("[CPF_REMOVIDO_LGPD]", redacted)

        if cls._LABELED_CPF_RE.search(redacted):
            if "CPF" not in detected:
                detected.append("CPF")
            redacted = cls._LABELED_CPF_RE.sub("CPF [CPF_REMOVIDO_LGPD]", redacted)

        if cls._CVV_RE.search(redacted):
            detected.append("CVV")
            redacted = cls._CVV_RE.sub("CVV [REMOVIDO_LGPD]", redacted)

        def _replace_card(match: re.Match[str]) -> str:
            digits = re.sub(r"\D", "", match.group(0))
            if _passes_luhn(digits):
                if "CARTAO" not in detected:
                    detected.append("CARTAO")
                return "[CARTAO_REMOVIDO_LGPD]"
            return match.group(0)

        redacted = cls._CARD_CANDIDATE_RE.sub(_replace_card, redacted)

        if cls._LABELED_DOC_RE.search(redacted):
            detected.append("DOCUMENTO_PESSOAL")
            redacted = cls._LABELED_DOC_RE.sub("[DOCUMENTO_REMOVIDO_LGPD]", redacted)

        return PIIScanResult(
            has_sensitive_data=len(detected) > 0,
            detected_types=detected,
            redacted_text=redacted,
        )

    @classmethod
    def validate_outbound_no_pii_request(cls, text: str) -> GuardrailVerdict:
        normalized = normalize_text_for_matching(text)
        patterns = [
            (
                r"\b(informe|mande|envie|digite|passe)\b.*\b(seu cpf|numero do cpf|seu rg|sua cnh|numero do cartao|cvv|senha)\b",
                "Solicitação proibida de dados sensíveis via WhatsApp (LGPD)",
            ),
            (
                r"\b(comprovante de renda|foto do documento|foto da cnh|foto do rg)\b",
                "Solicitação de documento pessoal desnecessário (LGPD)",
            ),
        ]
        violations = [reason for pat, reason in patterns if re.search(pat, normalized)]
        return GuardrailVerdict(
            allowed=len(violations) == 0,
            reason_code="LGPD_SENSITIVE_DATA_REQUEST" if violations else None,
            violations=violations,
        )


class CDCGuardrail:
    """Travas determinísticas do Código de Defesa do Consumidor (preços, prazos, transparência e proibição de promessas falsas)."""

    _PRICE_RE = re.compile(r"R\$\s*(\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,5}(?:[.,]\d{2})?)")
    _REAIS_RE = re.compile(
        r"\b(\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,5}(?:[.,]\d{2})?)\s*reais\b",
        re.IGNORECASE,
    )

    _DISCOUNT_PATTERNS = [
        (re.compile(r"\b\d{1,2}%\s*(?:de\s*)?desconto\b"), "Promessa de desconto percentual não autorizado"),
        (
            re.compile(
                r"\b(desconto especial|desconto exclusivo|fac[oa] mais barato|cortesia garantida|brinde garantido|sai de graca)\b"
            ),
            "Oferta comercial não autorizada na base oficial (CDC)",
        ),
    ]

    _DELIVERY_PATTERNS = [
        (
            re.compile(
                r"\b(fazemos delivery|entregamos na sua casa|mandamos por motoboy|taxa de entrega|frete gratis|entrega gratis|vai chegar na sua casa)\b"
            ),
            "Promessa proibida de delivery em operação 100% retirada no balcão",
        ),
    ]

    _ONLINE_PAYMENT_PATTERNS = [
        (
            re.compile(r"\b(chave pix|pague no pix|via pix|link de pagamento|pagar pelo link|pagar no app)\b"),
            "Promessa proibida de Pix/link online (pagamento presencial exclusivo)",
        ),
        (
            re.compile(r"https?://\S*(?:pix|pay|checkout|mercadopago|picpay|pagseguro)\S*"),
            "Link de pagamento não autorizado",
        ),
    ]

    _MANIPULATIVE_OUTBOUND_PATTERNS = [
        (re.compile(r"\b(ultima chance|so hoje ou nunca|ultimo aviso|acabando em \d+ minutos)\b"), "Falsa urgência manipuladora"),
        (
            re.compile(r"\b(vai perder|nao deixe passar|corre agora|se voce nao pedir|imperdivel|compre ja)\b"),
            "Linguagem coercitiva ou manipuladora",
        ),
    ]

    @classmethod
    def _parse_amount(cls, raw: str) -> float:
        if "." in raw and "," in raw:
            return round(float(raw.replace(".", "").replace(",", ".")), 2)
        if "," in raw:
            return round(float(raw.replace(",", ".")), 2)
        return round(float(raw), 2)

    @classmethod
    def extract_brl_amounts(cls, text: str) -> list[float]:
        source = text or ""
        raw_matches = cls._PRICE_RE.findall(source)
        without_rs = cls._PRICE_RE.sub(" ", source)
        raw_matches.extend(cls._REAIS_RE.findall(without_rs))
        return [cls._parse_amount(raw) for raw in raw_matches]

    @classmethod
    def validate_response(
        cls,
        text: str,
        config: VerticalConfig,
        *,
        allowed_extra_prices: set[float] | None = None,
        is_proactive_outbound: bool = False,
    ) -> GuardrailVerdict:
        violations: list[str] = []
        normalized = normalize_text_for_matching(text)

        # 1. LGPD check na saída
        lgpd_out = LGPDGuardrail.validate_outbound_no_pii_request(text)
        violations.extend(lgpd_out.violations)

        # 2. Preços inventados fora do catálogo oficial / total determinístico
        if config.guardrails.enforce_cdc_price_check:
            known_prices = config.catalog.all_known_prices()
            if allowed_extra_prices:
                known_prices.update(round(p, 2) for p in allowed_extra_prices)
            for quoted in cls.extract_brl_amounts(text):
                if all(abs(quoted - valid) > 0.02 for valid in known_prices):
                    violations.append(
                        f"Preço R$ {quoted:.2f} fora da tabela oficial (proibido pelo CDC)"
                    )

        # 3. Descontos não autorizados (remove apenas negação literal benigna antes de checar padrões)
        if not config.commercial_rules.allow_unauthorized_discounts:
            cleaned_disc = re.sub(
                r"\bnao (?:temos|fazemos|aplicamos|concedemos) desconto(?:s)?\b",
                "",
                normalized,
            )
            for pat, msg in cls._DISCOUNT_PATTERNS:
                if pat.search(cleaned_disc):
                    violations.append(msg)

        # 4. Delivery proibido
        if not config.commercial_rules.allow_delivery_promises:
            cleaned = re.sub(
                r"\bnao (?:fazemos|realizamos|trabalhamos com) delivery(?:/entrega)?\b",
                "",
                normalized,
            )
            cleaned = re.sub(r"\bsem delivery\b", "", cleaned)
            cleaned = re.sub(r"\bsem taxa de entrega\b", "", cleaned)
            for pat, msg in cls._DELIVERY_PATTERNS:
                if pat.search(cleaned):
                    violations.append(msg)

        # 5. Pix/Link proibido
        if not config.commercial_rules.allow_online_payment_links:
            cleaned_pay = re.sub(
                r"\bnao (?:trabalhamos com|aceitamos|geramos|enviamos) (?:chave )?pix\b",
                "",
                normalized,
            )
            cleaned_pay = re.sub(r"\bpix na maquininha\b", "", cleaned_pay)
            for pat, msg in cls._ONLINE_PAYMENT_PATTERNS:
                if pat.search(cleaned_pay):
                    violations.append(msg)

        # 6. Padrões customizados proibidos pela vertical
        for raw_pat in config.commercial_rules.forbidden_claims_patterns:
            if re.search(raw_pat, normalized):
                violations.append(f"Violação de regra comercial da vertical ({raw_pat})")

        # 7. Validação anti-manipulação em outbound/follow-up
        if is_proactive_outbound:
            for pat, msg in cls._MANIPULATIVE_OUTBOUND_PATTERNS:
                if pat.search(normalized):
                    violations.append(msg)
            if re.search(r"!{3,}", text):
                violations.append("Excesso de exclamações agressivas (!!!)")
            cleaned_caps = re.sub(r"\[PREENCHER[^\]]*\]", "", text)
            letters = re.sub(r"[^a-zA-ZÀ-ÿ]", "", cleaned_caps)
            if len(letters) >= 20:
                upper_count = len(re.sub(r"[^A-ZÀ-Ý]", "", letters))
                if upper_count / len(letters) > 0.5:
                    violations.append("Uso excessivo de CAIXA ALTA (tom agressivo)")

        reason_code = "CDC_COMPLIANCE_VIOLATION" if violations else None
        return GuardrailVerdict(
            allowed=len(violations) == 0,
            reason_code=reason_code,
            violations=violations,
        )


class MetaAntiBanGuardrail:
    """Travas determinísticas de políticas da Meta: relógio 24h, templates oficiais, rate limit e anti-spam."""

    META_ERROR_MAP: dict[int, MetaErrorAction] = {
        131049: MetaErrorAction(
            code=131049,
            classification="META_ECOSYSTEM_MARKETING_LIMIT",
            retryable=False,
            recommended_action="Respeitar limite de engajamento por usuário; aplicar cooldown e pausar follow-up",
            pause_followup=True,
        ),
        131048: MetaErrorAction(
            code=131048,
            classification="META_SPAM_RATE_LIMIT",
            retryable=True,
            recommended_action="Reduzir ritmo de disparos imediatamente (rate limit anti-spam Meta)",
            pause_followup=True,
        ),
        132015: MetaErrorAction(
            code=132015,
            classification="META_TEMPLATE_PAUSED",
            retryable=False,
            recommended_action="Template pausado por baixa qualidade na Meta; bloquear template e alertar gestor",
            block_template=True,
        ),
        131047: MetaErrorAction(
            code=131047,
            classification="META_REENGAGEMENT_WINDOW_EXPIRED",
            retryable=False,
            recommended_action="Janela de 24h expirada; enviar somente via Template Oficial aprovado",
        ),
    }

    @staticmethod
    def is_within_24h_window(
        last_inbound_at: str | datetime | None,
        now: datetime,
        window_hours: int = 24,
    ) -> tuple[bool, float | None]:
        if last_inbound_at is None:
            return False, None
        inbound_dt = (
            parse_iso_datetime(last_inbound_at)
            if isinstance(last_inbound_at, str)
            else last_inbound_at
        )
        if inbound_dt is None:
            return False, None
        now_utc = now if now.tzinfo else now.replace(tzinfo=UTC)
        now_utc = now_utc.astimezone(UTC)
        elapsed_hours = (now_utc - inbound_dt.astimezone(UTC)).total_seconds() / 3600.0
        # Tolera até 60s de clock skew sem liberar janela >= 24h
        return (-1.0 / 60.0) <= elapsed_hours < float(window_hours), round(elapsed_hours, 4)

    @classmethod
    def classify_meta_error(cls, error_code: int) -> MetaErrorAction:
        return cls.META_ERROR_MAP.get(
            error_code,
            MetaErrorAction(
                code=error_code,
                classification="META_UNKNOWN_ERROR",
                retryable=False,
                recommended_action=f"Registrar falha Meta {error_code} e notificar equipe técnica",
            ),
        )

    @classmethod
    def authorize_outbound(
        cls,
        *,
        lead: LeadRecord,
        kind: OutboundKind,
        config: VerticalConfig,
        storage: SQLiteStorage,
        now: datetime,
        template_name: str | None = None,
        require_approved_non_placeholder_template: bool = False,
    ) -> GuardrailVerdict:
        now_utc = now if now.tzinfo else now.replace(tzinfo=UTC)
        now_utc = now_utc.astimezone(UTC)

        # Handoffs internos para o vendedor/proprietário não sofrem bloqueio de funil do cliente
        if kind == "HANDOFF_INTERNAL":
            return GuardrailVerdict(allowed=True)

        # 1. LGPD Opt-out é absoluto e permanente
        if lead.opt_out:
            return GuardrailVerdict(
                allowed=False,
                reason_code="OPT_OUT_BLOCKED",
                violations=["Cliente solicitou opt-out (LGPD); envio proibido"],
            )

        # 2. Human takeover e pausa por eco humano bloqueiam automação e follow-ups
        if lead.human_takeover and kind in (
            "INBOUND_REPLY",
            "CATALOG_IMAGE_VIEW_ONCE",
            "FOLLOWUP_STAGE1",
            "FOLLOWUP_STAGE2_TEMPLATE",
        ):
            return GuardrailVerdict(
                allowed=False,
                reason_code="HUMAN_TAKEOVER_ACTIVE",
                violations=["Conversa sob atendimento humano (human_takeover=True)"],
            )

        coex_row = storage.get_coexistence_row(lead.phone)
        if coex_row and coex_row.get("mode") == "HUMAN_ECHO_PAUSED" and kind in (
            "INBOUND_REPLY",
            "CATALOG_IMAGE_VIEW_ONCE",
            "FOLLOWUP_STAGE1",
            "FOLLOWUP_STAGE2_TEMPLATE",
        ):
            auto_resume_dt = parse_iso_datetime(coex_row.get("auto_resume_at"))
            if auto_resume_dt is None or now_utc < auto_resume_dt.astimezone(UTC):
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="HUMAN_ECHO_PAUSED",
                    violations=["Conversa pausada por intervenção humana recente no WhatsApp Business App"],
                )

        # 3. Bloqueio de spam/brincalhão em fluxos proativos
        if lead.nivel_intencao == "BRINCALHAO_SPAM" and kind in (
            "FOLLOWUP_STAGE1",
            "FOLLOWUP_STAGE2_TEMPLATE",
            "OUTBOUND_TEMPLATE",
        ):
            return GuardrailVerdict(
                allowed=False,
                reason_code="SPAM_OR_PRANK_EXCLUDED",
                violations=["Lead classificado como brincalhão/spam não entra em régua proativa"],
            )

        # 4. Relógio rigoroso da janela de 24h da Meta
        in_window, elapsed_hours = cls.is_within_24h_window(
            lead.last_inbound_at, now_utc, config.guardrails.meta_window_hours
        )
        if kind in ("INBOUND_REPLY", "CATALOG_IMAGE_VIEW_ONCE", "FOLLOWUP_STAGE1"):
            if not in_window:
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="WINDOW_24H_EXPIRED",
                    violations=[
                        f"Janela gratuita de 24h da Meta expirada/inexistente (elapsed_h={elapsed_hours}); "
                        "texto livre bloqueado — use exclusivamente Template Oficial aprovado"
                    ],
                )

        # 5. Templates oficiais obrigatórios fora da janela de 24h / em campanhas
        if kind in ("FOLLOWUP_STAGE2_TEMPLATE", "OUTBOUND_TEMPLATE"):
            if not template_name:
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="MISSING_META_TEMPLATE",
                    violations=["Template oficial da Meta obrigatório para envio fora da janela de 24h"],
                )
            approved = set(config.followup.approved_templates)
            if approved and template_name not in approved:
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="UNAPPROVED_META_TEMPLATE",
                    violations=[f'Template "{template_name}" não consta na lista aprovada pela Meta'],
                )
            if storage.is_template_blocked(template_name):
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="TEMPLATE_PAUSED_BY_META",
                    violations=[f'Template "{template_name}" pausado/bloqueado na Meta (erro 132015)'],
                )
            if require_approved_non_placeholder_template and "[PREENCHER" in template_name:
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="PLACEHOLDER_TEMPLATE_BLOCKED",
                    violations=["Template ainda marcado com [PREENCHER]"],
                )

        # 6. Anti-disparo em massa não solicitado para campanhas promocionais/recorrentes
        if kind == "OUTBOUND_TEMPLATE":
            if not lead.is_existing_customer or not lead.has_consent:
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="UNSOLICITED_MASS_BLAST_BLOCKED",
                    violations=["Proibido disparar campanha para quem não é cliente com consentimento na base própria"],
                )

        # 7. Rate limiting por usuário
        dispatches = storage.list_outbound_dispatches(lead.phone)
        one_minute_ago = now_utc - timedelta(minutes=1)
        recent_minute = [
            d for d in dispatches if (dt := parse_iso_datetime(d["sent_at"])) and dt >= one_minute_ago
        ]
        if len(recent_minute) >= config.guardrails.rate_limit_max_messages_per_minute:
            return GuardrailVerdict(
                allowed=False,
                reason_code="RATE_LIMIT_PER_MINUTE",
                violations=["Limite de mensagens por minuto atingido para este contato"],
            )

        if kind in ("FOLLOWUP_STAGE1", "FOLLOWUP_STAGE2_TEMPLATE", "OUTBOUND_TEMPLATE"):
            min_interval = timedelta(seconds=config.guardrails.rate_limit_min_outbound_interval_seconds)
            proactive_24h_cutoff = now_utc - timedelta(hours=24)
            proactive_dispatches = [
                dt
                for d in dispatches
                if d["kind"] in ("FOLLOWUP_STAGE1", "FOLLOWUP_STAGE2_TEMPLATE", "OUTBOUND_TEMPLATE")
                and (dt := parse_iso_datetime(d["sent_at"])) is not None
            ]
            if any((now_utc - dt) < min_interval for dt in proactive_dispatches):
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="RATE_LIMIT_OUTBOUND_COOLDOWN",
                    violations=["Intervalo mínimo anti-spam entre disparos proativos não atingido"],
                )
            proactive_last_24h = [dt for dt in proactive_dispatches if dt >= proactive_24h_cutoff]
            if len(proactive_last_24h) >= config.guardrails.max_proactive_messages_per_24h:
                return GuardrailVerdict(
                    allowed=False,
                    reason_code="RATE_LIMIT_24H_PROACTIVE_CAP",
                    violations=["Limite máximo de mensagens proativas em 24h atingido"],
                )

        return GuardrailVerdict(allowed=True)


class GuardrailsEngine:
    """Fachada unificada de validação pré/pós-envio para o ROV Core."""

    def __init__(self, config: VerticalConfig, storage: SQLiteStorage) -> None:
        self.config = config
        self.storage = storage

    def check_inbound_lgpd(self, raw_text: str) -> tuple[bool, PIIScanResult]:
        is_opt_out = LGPDGuardrail.is_opt_out_command(raw_text)
        pii_scan = (
            LGPDGuardrail.scan_and_redact_pii(raw_text)
            if self.config.guardrails.redact_sensitive_pii
            else PIIScanResult(False, [], raw_text)
        )
        return is_opt_out, pii_scan

    def validate_reply_text(
        self,
        text: str,
        *,
        allowed_extra_prices: set[float] | None = None,
        is_proactive_outbound: bool = False,
    ) -> GuardrailVerdict:
        return CDCGuardrail.validate_response(
            text,
            self.config,
            allowed_extra_prices=allowed_extra_prices,
            is_proactive_outbound=is_proactive_outbound,
        )

    def authorize_outbound(
        self,
        *,
        lead: LeadRecord,
        kind: OutboundKind,
        now: datetime,
        template_name: str | None = None,
        require_non_placeholder_template: bool = False,
    ) -> GuardrailVerdict:
        return MetaAntiBanGuardrail.authorize_outbound(
            lead=lead,
            kind=kind,
            config=self.config,
            storage=self.storage,
            now=now,
            template_name=template_name,
            require_approved_non_placeholder_template=require_non_placeholder_template,
        )

    def record_dispatch(self, phone: str, kind: OutboundKind, now: datetime) -> None:
        self.storage.record_outbound_dispatch(phone, kind, utc_now_iso(now))
