"""Handler vertical da Minas Tchê (Uberlândia - MG) integrado ao ROV Core."""

from __future__ import annotations

import copy
import re
import uuid
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from configs.minas_tche.brand import (
    BRAND_INFO,
    MINAS_TCHE_COMMERCIAL_RULES,
    MINAS_TCHE_OPENING_HOURS,
    MINAS_TCHE_TONE,
)
from configs.minas_tche.catalog import calculate_half_and_half_price, create_minas_tche_catalog
from configs.minas_tche.contacts import (
    MINAS_TCHE_VENDORS,
    YunesIntegrationConfig,
    build_followup_config,
    build_guardrails_config,
    build_llm_config,
    build_meta_cloud_config,
    build_yunes_config,
)
from configs.minas_tche.yunes_adapter import (
    MockYunesAdapter,
    YunesAdapter,
    YunesAdapterError,
    submit_order_with_retry,
)
from rov_core.config import (
    CatalogBeverage,
    CatalogConfig,
    CatalogItem,
    CatalogModifier,
    VerticalConfig,
)
from rov_core.governance import InternalGovernanceManager
from rov_core.orchestrator import VerticalHandoffRequest, VerticalTurnResult
from rov_core.persistence import LeadRecord, utc_now_iso
from rov_core.phone import normalize_text_for_matching


def format_brl(value: float) -> str:
    return f"R$ {value:.2f}".replace(".", ",")


def _whole_word_re(alias: str) -> re.Pattern[str]:
    escaped = re.escape(normalize_text_for_matching(alias))
    return re.compile(rf"(^|[^a-z0-9]){escaped}(?=$|[^a-z0-9])")


def _new_empty_draft() -> dict[str, Any]:
    return {
        "client_order_id": f"mt-{uuid.uuid4().hex[:10]}",
        "stage": "IDLE",
        "pizzas": [],
        "beverages": [],
        "pickup_time": None,
        "pickup_date": None,
        "general_notes": None,
        "pending_clarification": None,
        "out_of_menu_attempts": 0,
        "clarification_turns": 0,
        "pizzas_summary": "",
    }


def build_minas_tche_config(catalog: CatalogConfig | None = None) -> VerticalConfig:
    return VerticalConfig(
        vertical_id=BRAND_INFO["vertical_id"],
        brand_name=BRAND_INFO["brand_name"],
        legal_name=BRAND_INFO["legal_name"],
        city=BRAND_INFO["city"],
        timezone=BRAND_INFO["timezone"],
        address=BRAND_INFO["address"],
        pickup_instructions=BRAND_INFO["pickup_instructions"],
        google_maps_url=BRAND_INFO["google_maps_url"],
        whatsapp_display_number=BRAND_INFO["whatsapp_display_number"],
        tone=copy.deepcopy(MINAS_TCHE_TONE),
        commercial_rules=copy.deepcopy(MINAS_TCHE_COMMERCIAL_RULES),
        catalog=catalog or create_minas_tche_catalog(),
        opening_hours=copy.deepcopy(MINAS_TCHE_OPENING_HOURS),
        vendors=copy.deepcopy(MINAS_TCHE_VENDORS),
        primary_handoff_vendor_id="lucas",
        escalation_vendor_ids=["geison"],
        allowed_governance_approvers=["geison", "lucas"],
        meta=build_meta_cloud_config(),
        followup=build_followup_config(),
        guardrails=build_guardrails_config(),
        llm=build_llm_config(),
        metadata={
            "reference_average_ticket_brl": "90.00",
            "reference_friday_conversations": "300",
        },
    )


class MinasTcheVerticalHandler:
    """Máquina de estados e parser determinístico de pedidos da Minas Tchê."""

    def __init__(
        self,
        *,
        config: VerticalConfig,
        yunes_adapter: YunesAdapter | None = None,
        yunes_config: YunesIntegrationConfig | None = None,
    ) -> None:
        self.config = config
        self.yunes_config = yunes_config or build_yunes_config()
        self.yunes_adapter: YunesAdapter = yunes_adapter or MockYunesAdapter(
            catalog=self.config.catalog,
            store_code=self.yunes_config.store_code,
        )
        self._approved_faqs: dict[str, str] = {}

    def set_approved_faq(self, key: str, text: str) -> None:
        self._approved_faqs[key] = text

    def _ensure_draft(self, lead: LeadRecord) -> dict[str, Any]:
        if not lead.draft_state or "client_order_id" not in lead.draft_state:
            lead.draft_state = _new_empty_draft()
        return lead.draft_state

    def _record_objection(self, lead: LeadRecord, objection: str) -> None:
        if objection not in lead.objections:
            lead.objections.append(objection)

    def _record_interested_product(self, lead: LeadRecord, product_name: str) -> None:
        if product_name not in lead.interested_products:
            lead.interested_products.append(product_name)

    def _sync_pizzas_summary(self, draft: dict[str, Any]) -> None:
        parts: list[str] = []
        for p in draft.get("pizzas") or []:
            flavors = p["flavors"]
            label = (
                f"Meio {flavors[0]['name']} / Meio {flavors[1]['name']}"
                if len(flavors) == 2
                else flavors[0]["name"]
            )
            parts.append(f"{p['quantity']}x Pizza Grande ({label})")
        for b in draft.get("beverages") or []:
            parts.append(f"{b['quantity']}x {b['name']}")
        draft["pizzas_summary"] = "; ".join(parts)

    def _collect_allowed_prices(self, draft: dict[str, Any]) -> set[float]:
        prices: set[float] = set()
        total = 0.0
        for p in draft.get("pizzas") or []:
            unit = float(p["unit_price_brl"])
            line = round(unit * int(p["quantity"]), 2)
            prices.add(round(unit, 2))
            prices.add(line)
            total += line
        for b in draft.get("beverages") or []:
            unit = float(b["unit_price_brl"])
            line = round(unit * int(b["quantity"]), 2)
            prices.add(round(unit, 2))
            prices.add(line)
            total += line
        if total > 0:
            prices.add(round(total, 2))
        return prices

    def handle_inbound(
        self,
        *,
        lead: LeadRecord,
        text: str,
        message_id: str,
        now: datetime,
        governance: InternalGovernanceManager,
    ) -> VerticalTurnResult:
        draft = self._ensure_draft(lead)
        normalized = normalize_text_for_matching(text)

        # 1. Consulta de status de pedido existente (MT-XXXX)
        code_match = re.search(r"\bMT-\d{4}\b", text, re.IGNORECASE)
        if code_match and re.search(r"\b(status|como esta|pronto|andamento|pedido)\b", normalized):
            pickup_code = code_match.group(0).upper()
            status_resp = self.yunes_adapter.get_order_status(pickup_code)
            if status_resp:
                reply = (
                    f"Seu pedido *{status_resp.pickup_code}* está com status *{status_resp.status}* "
                    f"(retirada prevista para {status_resp.pickup_time}, total {format_brl(status_resp.total_brl)} "
                    "— pagamento na maquininha Stone na retirada)."
                )
                return VerticalTurnResult(
                    handled=True,
                    reply_text=reply,
                    allowed_extra_prices={round(status_resp.total_brl, 2)},
                    schedule_followup=False,
                )
            return VerticalTurnResult(
                handled=True,
                reply_text=f"Não encontrei o código *{pickup_code}* no sistema. Se quiser, posso transferir para um atendente verificar!",
                schedule_followup=False,
            )

        # 2. Se aguardando confirmação final
        if draft.get("stage") == "AWAITING_CONFIRMATION":
            confirm_res = self._handle_confirmation_stage(lead, draft, normalized, now, governance)
            if confirm_res is not None:
                return confirm_res

        # 3. Regra crítica: 0% delivery — SOMENTE retirada no balcão
        if self._is_delivery_inquiry(normalized):
            self._record_objection(lead, "Solicitou delivery (casa opera 100% retirada no balcão)")
            also_ordered = self._has_concrete_catalog_item(normalized)
            order_note = (
                "Posso montar esse pedido para você retirar no balcão?"
                if also_ordered
                else "Se quiser, posso já montar seu pedido e agendar o horário de retirada!"
            )
            saved_note = " Seu rascunho atual continua salvo!" if draft.get("pizzas") else ""
            reply = (
                f"No momento *não fazemos delivery/entrega* — atendemos *somente com retirada no balcão* aqui no {self.config.brand_name}.\n"
                f"Endereço: {self.config.address}\n"
                "Pagamento: somente na maquininha Stone na hora da retirada.\n\n"
                f"{order_note}{saved_note}"
            )
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="EM_ATENDIMENTO",
            )

        # 4. Regra crítica: pagamento SOMENTE na Stone na retirada
        if self._is_online_payment_inquiry(normalized):
            self._record_objection(lead, "Perguntou sobre pagamento antecipado via Pix/link online")
            return VerticalTurnResult(
                handled=True,
                reply_text=self._build_stone_only_reply(),
                next_funnel_status="EM_ATENDIMENTO",
            )

        # 5. Rodízio no salão (ou critério de fechamento de reserva de rodízio para humano)
        if re.search(r"\brodizio\b", normalized) and not re.search(r"\bpizza grande\b", normalized):
            if re.search(r"\b(fechar|reservar|reserva|confirmar mesa|aniversario)\b", normalized):
                self._record_interested_product(lead, "Reserva de Rodízio no Salão")
                return VerticalTurnResult(
                    handled=True,
                    handoff_request=VerticalHandoffRequest(
                        reason="CLOSING_READY",
                        triggered_by="RULE_RODIZIO_CLOSING",
                        summary=f'Cliente pronto para fechamento/reserva de rodízio: "{text}"',
                    ),
                )
            faq = self._approved_faqs.get("rodizio")
            reply = faq or (
                f"{self.config.commercial_rules.dine_in_summary}\n\n"
                "Se quiser pedir pizza grande para *retirada no balcão*, é só me mandar os sabores e o horário de retirada!"
            )
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="EM_ATENDIMENTO",
            )

        # 6. Esclarecimento pendente
        if draft.get("stage") == "CLARIFYING" and draft.get("pending_clarification"):
            clarified = self._handle_pending_clarification(
                lead, draft, text, normalized, message_id, now, governance
            )
            if clarified is not None:
                return clarified

        # 7. Aguardando apenas horário de retirada
        if draft.get("stage") == "AWAITING_PICKUP_TIME":
            time_ext = self._extract_pickup_time(normalized)
            if time_ext["found"] and not self._has_order_items_in_text(normalized):
                return self._apply_extracted_pickup_time(lead, draft, time_ext, now)

        # 8. Pedido de cardápio, foto ou saudação simples
        is_menu_req = bool(
            re.search(
                r"\b(cardapio|menu|sabores|opcoes|valores|precos|tabela|quais pizzas|quanto custa|foto|fotos|imagem)\b",
                normalized,
            )
        )
        is_simple_greeting = bool(
            re.match(
                r"^(oi|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|td bem|alo)[!?. ]*$",
                normalized,
            )
        )

        if is_menu_req and not self._has_explicit_order_verb(normalized):
            media_key = self._pick_media_key_for_text(normalized)
            return VerticalTurnResult(
                handled=True,
                reply_text=self._build_menu_reply(),
                next_funnel_status="EM_ATENDIMENTO",
                attach_catalog_media_key=media_key,
            )

        if is_simple_greeting:
            name_suffix = f", {lead.name}" if lead.name else ""
            reply = self.config.tone.greeting_template.format(name_suffix=name_suffix)
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="EM_ATENDIMENTO",
                schedule_followup=False,
            )

        # 9. Validações explícitas antes de montar itens
        contradiction = self._detect_contradiction(normalized)
        if contradiction:
            draft["stage"] = "CLARIFYING"
            draft["pending_clarification"] = {
                "type": "CONTRADICTORY_NOTES",
                "options": contradiction["options"],
                "candidate_raw_text": normalized,
                "prompt_asked": contradiction["question"],
            }
            return VerticalTurnResult(
                handled=True,
                reply_text=contradiction["question"],
                next_funnel_status="QUALIFICADO",
            )

        time_ext = self._extract_pickup_time(normalized)
        if time_ext.get("multiple_conflicting_times"):
            times = time_ext["multiple_conflicting_times"]
            reply = (
                f"Você mencionou mais de um horário ({' ou '.join(times)}). "
                "Qual horário exato você prefere para retirar seu pedido no balcão?"
            )
            draft["stage"] = "CLARIFYING"
            draft["pending_clarification"] = {
                "type": "CONTRADICTORY_NOTES",
                "options": times,
                "candidate_raw_text": normalized,
                "prompt_asked": reply,
            }
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="QUALIFICADO",
            )

        invalid_qty = self._detect_invalid_quantity(normalized)
        if invalid_qty:
            if invalid_qty["escalate_out_of_menu"]:
                return VerticalTurnResult(
                    handled=True,
                    handoff_request=VerticalHandoffRequest(
                        reason="OUT_OF_MENU",
                        triggered_by="RULE_OUT_OF_MENU",
                        summary=f"Quantidade acima do limite padrão WhatsApp ({invalid_qty['qty']}): \"{text}\"",
                    ),
                )
            return VerticalTurnResult(
                handled=True,
                reply_text=str(invalid_qty["message"]),
                next_funnel_status="EM_ATENDIMENTO",
            )

        unsupported_size = self._detect_unsupported_size(normalized)
        if unsupported_size:
            reply = (
                f"No momento trabalhamos apenas com *Pizza Grande ({self.config.catalog.size_label} — {self.config.catalog.slices_label})* "
                f"para retirada no balcão — não temos tamanho {unsupported_size}. Gostaria de pedir uma Pizza Grande?"
            )
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="EM_ATENDIMENTO",
            )

        if (
            re.search(
                r"\b(a mesma|o mesmo|pedido) de sempre\b|\bigual (a |da )?(ultima|anterior)\b",
                normalized,
            )
            and not self._has_concrete_catalog_item(normalized)
        ):
            last_order = lead.order_history[-1] if lead.order_history else None
            question = (
                f"Encontrei seu último pedido registrado ({last_order['summary']}). "
                "Como não quero confirmar nada errado, por favor me confirme quais sabores você quer hoje e o horário de retirada no balcão!"
                if last_order
                else "Para não errar seu pedido, você pode me dizer certinho qual sabor de *Pizza Grande* você gostaria hoje (e o horário de retirada no balcão)?"
            )
            draft["stage"] = "CLARIFYING"
            draft["pending_clarification"] = {
                "type": "REPEAT_LAST_ORDER",
                "prompt_asked": question,
            }
            return VerticalTurnResult(
                handled=True,
                reply_text=question,
                next_funnel_status="QUALIFICADO",
            )

        # 10. Parsing de itens do pedido
        parsed = self._parse_order_request(normalized)

        if parsed.get("ambiguous_split"):
            split = parsed["ambiguous_split"]
            flavors: list[CatalogItem] = split["flavors"]
            for fl in flavors:
                self._record_interested_product(lead, fl.name)
            flavor_names = " e ".join(f.name for f in flavors)
            question = (
                f"Para deixar tudo certinho: você gostaria de *1 pizza grande meio-a-meio* "
                f"(metade {flavors[0].name} e metade {flavors[1].name}) ou *2 pizzas grandes inteiras* "
                f"(1 de {flavors[0].name} e 1 de {flavors[1].name})?"
                if len(flavors) == 2
                else f"Você mencionou {len(flavors)} sabores ({flavor_names}). No formato grande montamos até 2 sabores meio-a-meio por pizza. Gostaria de pizzas inteiras ou quais 2 sabores deseja combinar meio-a-meio?"
            )
            if time_ext["found"] and not time_ext.get("invalid_format_str"):
                pre_time = self._validate_pickup_time(time_ext, now)
                if pre_time["valid"]:
                    draft["pickup_time"] = pre_time["normalized_time"]
                    draft["pickup_date"] = self._local_date_str(now)

            draft["stage"] = "CLARIFYING"
            draft["pending_clarification"] = {
                "type": "FLAVOR_SPLIT",
                "candidate_flavors": [f.id for f in flavors],
                "candidate_crust_id": split["crust"].id if split.get("crust") else None,
                "candidate_addon_ids": [a.id for a in split.get("addons") or []],
                "candidate_notes": split.get("notes"),
                "prompt_asked": question,
            }
            return VerticalTurnResult(
                handled=True,
                reply_text=question,
                next_funnel_status="QUALIFICADO",
            )

        if parsed.get("ambiguous_beverage"):
            fam = parsed["ambiguous_beverage"]
            question = (
                "Você prefere *Coca-Cola 2L* (R$ 15,00), *Coca-Cola Zero 2L* (R$ 15,00) ou *Coca-Cola Lata 350ml* (R$ 7,00)?"
                if fam == "COCA"
                else "Você prefere *Guaraná Antarctica 2L* (R$ 13,00) ou *Guaraná Lata 350ml* (R$ 6,50)?"
            )
            draft["stage"] = "CLARIFYING"
            draft["pending_clarification"] = {
                "type": "BEVERAGE_VARIANT",
                "beverage_family": fam,
                "prompt_asked": question,
            }
            return VerticalTurnResult(
                handled=True,
                reply_text=question,
                next_funnel_status="QUALIFICADO",
            )

        if parsed.get("unknown_item_text"):
            unknown_txt = str(parsed["unknown_item_text"])
            draft["out_of_menu_attempts"] = int(draft.get("out_of_menu_attempts", 0)) + 1
            governance.notify_missing_operational_info(
                category="MENU_ITEM",
                detail=f'Cliente solicitou item não encontrado no cardápio padrão: "{unknown_txt}"',
                customer_query=text,
                suggested_field_marker="[PREENCHER: confirmar se item existe no Yunes ou manter fora do cardápio]",
                now=now,
            )
            if draft["out_of_menu_attempts"] >= 2:
                return VerticalTurnResult(
                    handled=True,
                    handoff_request=VerticalHandoffRequest(
                        reason="OUT_OF_MENU",
                        triggered_by="RULE_OUT_OF_MENU",
                        summary=f'Cliente insistiu em item fora do cardápio após orientação: "{text}"',
                    ),
                )
            flavor_list = "\n".join(
                f"• {f.name} ({format_brl(f.price_brl)})"
                for f in self.config.catalog.items[:8]
                if f.available
            )
            reply = (
                f"Desculpe, não temos *{unknown_txt}* no nosso cardápio de retirada no balcão.\n\n"
                f"Nossos principais sabores de *Pizza Grande* disponíveis hoje são:\n{flavor_list}\n\n"
                "Qual desses sabores você gostaria de pedir? (Se precisar de algo especial fora do cardápio, me avise que chamo um atendente.)"
            )
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="EM_ATENDIMENTO",
            )

        pizzas: list[dict[str, Any]] = parsed.get("pizzas") or []
        beverages: list[dict[str, Any]] = parsed.get("beverages") or []
        if pizzas or beverages:
            draft["pizzas"].extend(pizzas)
            draft["beverages"].extend(beverages)
            draft["stage"] = "COLLECTING_ORDER"
            for p in pizzas:
                for fl in p["flavors"]:
                    self._record_interested_product(lead, fl["name"])
            for b in beverages:
                self._record_interested_product(lead, b["name"])
            self._sync_pizzas_summary(draft)

        if time_ext["found"]:
            val = self._validate_pickup_time(time_ext, now)
            if not val["valid"]:
                return VerticalTurnResult(
                    handled=True,
                    reply_text=str(val["message"]),
                    next_funnel_status="AGUARDANDO_HORARIO" if (draft["pizzas"] or draft["beverages"]) else "EM_ATENDIMENTO",
                    allowed_extra_prices=self._collect_allowed_prices(draft),
                )
            draft["pickup_time"] = val["normalized_time"]
            draft["pickup_date"] = self._local_date_str(now)

        if draft["pizzas"] or draft["beverages"]:
            return self._advance_order_draft(lead, draft, now)

        if is_menu_req:
            return VerticalTurnResult(
                handled=True,
                reply_text=self._build_menu_reply(),
                next_funnel_status="EM_ATENDIMENTO",
                attach_catalog_media_key="catalog_highlight",
            )

        # Fallback para o motor de IA enxuto (ou orientação padrão)
        return VerticalTurnResult(handled=False, next_funnel_status="EM_ATENDIMENTO")

    def _advance_order_draft(
        self, lead: LeadRecord, draft: dict[str, Any], now: datetime
    ) -> VerticalTurnResult:
        self._sync_pizzas_summary(draft)
        allowed_prices = self._collect_allowed_prices(draft)

        if not draft.get("pickup_time"):
            draft["stage"] = "AWAITING_PICKUP_TIME"
            slots = self._compute_available_pickup_slots(now)
            slots_text = (
                f"Horários disponíveis hoje: {', '.join(slots[:4])}."
                if slots
                else "Consulte nossos horários de funcionamento."
            )
            reply = (
                f"Anotei seus itens! Para qual horário você gostaria de agendar a *retirada no balcão*? ({slots_text})"
            )
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="AGUARDANDO_HORARIO",
                allowed_extra_prices=allowed_prices,
            )

        draft["stage"] = "AWAITING_CONFIRMATION"
        return VerticalTurnResult(
            handled=True,
            reply_text=self._build_order_summary_reply(draft),
            next_funnel_status="AGUARDANDO_CONFIRMACAO",
            allowed_extra_prices=allowed_prices,
        )

    def _handle_confirmation_stage(
        self,
        lead: LeadRecord,
        draft: dict[str, Any],
        normalized: str,
        now: datetime,
        governance: InternalGovernanceManager,
    ) -> VerticalTurnResult | None:
        allowed_prices = self._collect_allowed_prices(draft)

        if self._is_online_payment_inquiry(normalized):
            self._record_objection(lead, "Perguntou sobre Pix/pagamento online na confirmação")
            reply = (
                f"{self._build_stone_only_reply()}\n\n"
                "Estando tudo certo com o pagamento na maquininha Stone na retirada, posso confirmar seu pedido? (Responda *Sim* para confirmar)"
            )
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="AGUARDANDO_CONFIRMACAO",
                allowed_extra_prices=allowed_prices,
            )

        if self._is_delivery_inquiry(normalized):
            self._record_objection(lead, "Perguntou sobre delivery na confirmação")
            reply = (
                f"Lembrando que não fazemos delivery — este pedido é para *retirada no balcão* às {draft['pickup_time']}. "
                "Deseja confirmar a retirada no balcão? (Responda *Sim* para confirmar ou *Cancelar* para desistir)"
            )
            return VerticalTurnResult(
                handled=True,
                reply_text=reply,
                next_funnel_status="AGUARDANDO_CONFIRMACAO",
                allowed_extra_prices=allowed_prices,
            )

        is_confirm = bool(
            re.match(
                r"^(sim|s|ok|confirmo|confirmado|pode confirmar|pode mandar|manda|manda ver|fechado|isso|isso mesmo|beleza|perfeito|bora|pode fechar|ta certo|tudo certo|combinado)[!., ]*$",
                normalized,
            )
            or re.search(r"\bpode confirmar\b|\bconfirmar pedido\b", normalized)
        )
        if is_confirm:
            return self._submit_confirmed_order(lead, draft, now, governance)

        is_cancel = bool(
            re.match(
                r"^(nao|n|nao quero|nao quero mais|cancela|cancelar|desisto|desistir|deixa pra la)[!., ]*$",
                normalized,
            )
        )
        if is_cancel:
            lead.draft_state = _new_empty_draft()
            return VerticalTurnResult(
                handled=True,
                reply_text="Tudo bem, cancelei este rascunho de pedido. Se quiser montar outro pedido para retirada no balcão, é só me chamar!",
                next_funnel_status="EM_ATENDIMENTO",
                schedule_followup=False,
            )

        if re.search(r"\b(mudar|trocar|alterar)\b.*\bhorario\b", normalized):
            time_ext = self._extract_pickup_time(normalized)
            if time_ext["found"]:
                return self._apply_extracted_pickup_time(lead, draft, time_ext, now)

        if self._has_concrete_catalog_item(normalized):
            return None

        return VerticalTurnResult(
            handled=True,
            reply_text="Não entendi se você quer confirmar o pedido acima. Por favor, responda *Sim* para enviar à cozinha, ou me diga o que deseja alterar (ou *Cancelar*).",
            next_funnel_status="AGUARDANDO_CONFIRMACAO",
            allowed_extra_prices=allowed_prices,
        )

    def _submit_confirmed_order(
        self,
        lead: LeadRecord,
        draft: dict[str, Any],
        now: datetime,
        governance: InternalGovernanceManager,
    ) -> VerticalTurnResult:
        items: list[dict[str, Any]] = []
        total_brl = 0.0

        for pizza in draft["pizzas"]:
            item_total = round(float(pizza["unit_price_brl"]) * int(pizza["quantity"]), 2)
            total_brl += item_total
            items.append(
                {
                    "kind": "PIZZA",
                    "quantity": int(pizza["quantity"]),
                    "size": "GRANDE",
                    "flavors": pizza["flavors"],
                    "crust": pizza.get("crust"),
                    "addons": pizza.get("addons") or [],
                    "notes": pizza.get("notes"),
                    "unit_price_brl": float(pizza["unit_price_brl"]),
                    "total_price_brl": item_total,
                }
            )

        for bev in draft["beverages"]:
            item_total = round(float(bev["unit_price_brl"]) * int(bev["quantity"]), 2)
            total_brl += item_total
            items.append(
                {
                    "kind": "BEVERAGE",
                    "quantity": int(bev["quantity"]),
                    "beverage": {"id": bev["beverage_id"], "name": bev["name"]},
                    "unit_price_brl": float(bev["unit_price_brl"]),
                    "total_price_brl": item_total,
                }
            )

        total_brl = round(total_brl, 2)
        payload = {
            "client_order_id": draft["client_order_id"],
            "store_code": self.yunes_config.store_code,
            "origin": "WHATSAPP_AI",
            "fulfillment_type": "COUNTER_PICKUP",
            "payment_method": "STONE_ON_PICKUP",
            "payment_status": "PENDING_ON_PICKUP",
            "stone_terminal_label": self.yunes_config.stone_terminal_label,
            "customer": {"phone": lead.phone, "name": lead.name},
            "pickup_date": draft.get("pickup_date") or self._local_date_str(now),
            "pickup_time": draft["pickup_time"],
            "items": items,
            "subtotal_brl": total_brl,
            "total_brl": total_brl,
            "general_notes": draft.get("general_notes"),
            "created_at": utc_now_iso(now),
        }

        try:
            receipt, _attempts = submit_order_with_retry(
                self.yunes_adapter,
                payload,
                self.yunes_config.max_retries,
            )
        except YunesAdapterError as exc:
            governance.notify_external_system_failure(
                system_name="Yunes",
                customer_phone=lead.phone,
                client_order_id=payload["client_order_id"],
                error_code=exc.code,
                error_message=str(exc),
                attempts=self.yunes_config.max_retries + 1,
                now=now,
            )
            return VerticalTurnResult(
                handled=True,
                handoff_request=VerticalHandoffRequest(
                    reason="ORDER_ISSUE",
                    triggered_by="YUNES_FAILURE",
                    summary=f"Falha no envio automático para Yunes ({exc.code}: {exc}). Cliente confirmou pedido de {format_brl(total_brl)} para retirada às {payload['pickup_time']}.",
                    is_critical_complaint=True,
                ),
            )
        except Exception as exc:
            governance.notify_external_system_failure(
                system_name="Yunes",
                customer_phone=lead.phone,
                client_order_id=payload["client_order_id"],
                error_code="YUNES_UNAVAILABLE",
                error_message=str(exc),
                attempts=self.yunes_config.max_retries + 1,
                now=now,
            )
            return VerticalTurnResult(
                handled=True,
                handoff_request=VerticalHandoffRequest(
                    reason="ORDER_ISSUE",
                    triggered_by="YUNES_FAILURE",
                    summary=f"Falha no envio automático para Yunes: {exc}",
                    is_critical_complaint=True,
                ),
            )

        draft["stage"] = "COMPLETED"
        self._sync_pizzas_summary(draft)
        now_iso = utc_now_iso(now)
        lead.is_existing_customer = True
        lead.has_consent = True
        lead.last_order_at = now_iso
        lead.order_history.append(
            {
                "yunes_order_id": receipt.yunes_order_id,
                "pickup_code": receipt.pickup_code,
                "total_brl": total_brl,
                "created_at": now_iso,
                "summary": draft["pizzas_summary"],
            }
        )

        reply = (
            "Pedido confirmado com sucesso! 🍕\n\n"
            f"*Código de retirada:* {receipt.pickup_code}\n"
            f"*Horário de retirada no balcão:* {payload['pickup_time']}\n"
            f"*Total:* {format_brl(total_brl)}\n"
            "*Pagamento:* Somente na maquininha Stone na retirada.\n"
            f"*Endereço:* {self.config.address}\n\n"
            f"Obrigado por pedir no *{self.config.brand_name}*!"
        )
        return VerticalTurnResult(
            handled=True,
            reply_text=reply,
            next_funnel_status="CONVERTIDO",
            order_submitted={
                "yunes_order_id": receipt.yunes_order_id,
                "pickup_code": receipt.pickup_code,
                "total_brl": total_brl,
            },
            allowed_extra_prices=self._collect_allowed_prices(draft) | {total_brl},
            schedule_followup=False,
        )

    def _handle_pending_clarification(
        self,
        lead: LeadRecord,
        draft: dict[str, Any],
        raw_text: str,
        normalized: str,
        message_id: str,
        now: datetime,
        governance: InternalGovernanceManager,
    ) -> VerticalTurnResult | None:
        pending = draft["pending_clarification"]
        p_type = pending["type"]

        # Proteção determinística contra loop infinito de esclarecimento
        draft["clarification_turns"] = int(draft.get("clarification_turns", 0)) + 1
        if draft["clarification_turns"] > self.config.guardrails.max_clarification_turns:
            draft["pending_clarification"] = None
            draft["clarification_turns"] = 0
            return VerticalTurnResult(
                handled=True,
                handoff_request=VerticalHandoffRequest(
                    reason="OUT_OF_MENU",
                    triggered_by="RULE_MAX_CLARIFICATION_TURNS",
                    summary=f"Limite de tentativas de esclarecimento atingido; última msg: \"{raw_text}\"",
                ),
            )

        if p_type == "FLAVOR_SPLIT":
            flavor_ids: list[str] = pending["candidate_flavors"]
            flavors = [f for fid in flavor_ids if (f := self.config.catalog.find_item_by_id(fid)) is not None]
            crust = self._find_modifier_by_id(pending.get("candidate_crust_id"))
            addons = [
                a
                for aid in (pending.get("candidate_addon_ids") or [])
                if (a := self._find_modifier_by_id(aid)) is not None
            ]
            notes = pending.get("candidate_notes")
            time_ext = self._extract_pickup_time(normalized)

            chose_half = bool(
                re.search(r"\b(meio|meia|metade|1/2|meio a meio|junta|juntas|uma so|1 pizza|uma pizza)\b", normalized)
            )
            chose_multi = bool(
                re.search(r"\b(2 pizzas|duas|inteiras|separadas|uma de cada|cada uma|duas inteiras)\b", normalized)
            )

            if len(flavors) == 2 and chose_half and not chose_multi:
                unit_price = self._compute_pizza_unit_price(flavors[0], flavors[1], crust, addons)
                draft["pizzas"].append(
                    {
                        "id": f"item-{uuid.uuid4().hex[:8]}",
                        "quantity": 1,
                        "flavors": [
                            {"id": flavors[0].id, "name": flavors[0].name, "fraction": 0.5},
                            {"id": flavors[1].id, "name": flavors[1].name, "fraction": 0.5},
                        ],
                        "crust": {"id": crust.id, "name": crust.name, "unit_price_brl": crust.price_brl} if crust else None,
                        "addons": [{"id": a.id, "name": a.name, "unit_price_brl": a.price_brl} for a in addons],
                        "notes": notes,
                        "unit_price_brl": unit_price,
                    }
                )
                draft["pending_clarification"] = None
                draft["clarification_turns"] = 0
                if time_ext["found"]:
                    val = self._validate_pickup_time(time_ext, now)
                    if not val["valid"]:
                        return VerticalTurnResult(
                            handled=True,
                            reply_text=str(val["message"]),
                            next_funnel_status="AGUARDANDO_HORARIO",
                            allowed_extra_prices=self._collect_allowed_prices(draft),
                        )
                    draft["pickup_time"] = val["normalized_time"]
                    draft["pickup_date"] = self._local_date_str(now)
                return self._advance_order_draft(lead, draft, now)

            if chose_multi and not chose_half:
                for fl in flavors:
                    unit_price = self._compute_pizza_unit_price(fl, None, crust, addons)
                    draft["pizzas"].append(
                        {
                            "id": f"item-{uuid.uuid4().hex[:8]}",
                            "quantity": 1,
                            "flavors": [{"id": fl.id, "name": fl.name, "fraction": 1}],
                            "crust": {"id": crust.id, "name": crust.name, "unit_price_brl": crust.price_brl} if crust else None,
                            "addons": [{"id": a.id, "name": a.name, "unit_price_brl": a.price_brl} for a in addons],
                            "notes": notes,
                            "unit_price_brl": unit_price,
                        }
                    )
                draft["pending_clarification"] = None
                draft["clarification_turns"] = 0
                if time_ext["found"]:
                    val = self._validate_pickup_time(time_ext, now)
                    if not val["valid"]:
                        return VerticalTurnResult(
                            handled=True,
                            reply_text=str(val["message"]),
                            next_funnel_status="AGUARDANDO_HORARIO",
                            allowed_extra_prices=self._collect_allowed_prices(draft),
                        )
                    draft["pickup_time"] = val["normalized_time"]
                    draft["pickup_date"] = self._local_date_str(now)
                return self._advance_order_draft(lead, draft, now)

            return VerticalTurnResult(
                handled=True,
                reply_text="Só para não errar seu pedido: você quer *1 pizza grande meio-a-meio* ou *2 pizzas grandes inteiras*?",
                next_funnel_status="QUALIFICADO",
            )

        if p_type == "BEVERAGE_VARIANT":
            matched_bevs = self._match_beverages(normalized)
            if matched_bevs:
                draft["beverages"].extend(matched_bevs)
                draft["pending_clarification"] = None
                draft["clarification_turns"] = 0
                return self._advance_order_draft(lead, draft, now)

            fam = pending.get("beverage_family")
            bev_id: str | None = None
            if fam == "COCA":
                if re.search(r"\blata\b|\b350\b", normalized):
                    bev_id = "bev_coca_lata"
                elif re.search(r"\bzero\b", normalized):
                    bev_id = "bev_coca_zero_2l"
                elif re.search(r"\b2l\b|\b2 litros\b|\bnormal\b|\btradicional\b|\bgarrafa\b", normalized):
                    bev_id = "bev_coca_2l"
            elif fam == "GUARANA":
                if re.search(r"\blata\b|\b350\b", normalized):
                    bev_id = "bev_guarana_lata"
                elif re.search(r"\b2l\b|\b2 litros\b|\bgarrafa\b", normalized):
                    bev_id = "bev_guarana_2l"

            if bev_id:
                bev_obj = next(b for b in self.config.catalog.beverages if b.id == bev_id)
                draft["beverages"].append(self._to_draft_beverage(bev_obj, 1))
                draft["pending_clarification"] = None
                draft["clarification_turns"] = 0
                return self._advance_order_draft(lead, draft, now)

            return VerticalTurnResult(
                handled=True,
                reply_text=str(pending["prompt_asked"]),
                next_funnel_status="QUALIFICADO",
            )

        if p_type == "CONTRADICTORY_NOTES":
            saved_raw = pending.get("candidate_raw_text")
            draft["pending_clarification"] = None
            draft["clarification_turns"] = 0
            draft["stage"] = "COLLECTING_ORDER" if draft["pizzas"] else "IDLE"

            if saved_raw and not self._has_concrete_catalog_item(normalized):
                cleaned = str(saved_raw)
                if re.search(r"\bsem cebola\b", normalized):
                    cleaned = re.sub(
                        r"\b(?:mas\s+)?(?:com\s+)?(?:bastante|muita|extra)?\s*cebola(?:\s+normal|\s+extra)?\b",
                        " ",
                        cleaned,
                    )
                    if not re.search(r"\bsem cebola\b", cleaned):
                        cleaned = f"{cleaned} sem cebola"
                elif re.search(r"\bcom cebola\b", normalized):
                    cleaned = re.sub(r"\bsem cebola\b", " ", cleaned)

                if re.search(r"\bsem borda\b", normalized):
                    cleaned = re.sub(
                        r"\bborda\s+(?:recheada\s+)?(?:de\s+)?(catupiry|cheddar|cream cheese|chocolate)\b",
                        " ",
                        cleaned,
                    )
                elif re.search(r"\bcom borda\b|\bborda\b", normalized):
                    cleaned = re.sub(r"\bsem borda\b", " ", cleaned)

                chosen_time = self._extract_pickup_time(normalized)
                if chosen_time["found"] and chosen_time.get("raw_time_str"):
                    cleaned = re.sub(r"\b\d{1,2}[:h]\d{2}\b|\b\d{1,2}h\b", " ", cleaned)
                    cleaned = f"{cleaned} para retirar as {chosen_time['raw_time_str']}"

                cleaned = re.sub(r"\s+", " ", cleaned).strip()
                if not self._detect_contradiction(cleaned):
                    return self.handle_inbound(
                        lead=lead, text=cleaned, message_id=message_id, now=now, governance=governance
                    )

            time_ext = self._extract_pickup_time(normalized)
            if (
                time_ext["found"]
                and not time_ext.get("multiple_conflicting_times")
                and not self._has_concrete_catalog_item(normalized)
            ):
                return self._apply_extracted_pickup_time(lead, draft, time_ext, now)
            return None

        if p_type == "REPEAT_LAST_ORDER":
            draft["pending_clarification"] = None
            draft["clarification_turns"] = 0
            draft["stage"] = "IDLE"
            if self._has_concrete_catalog_item(normalized):
                return None
            return VerticalTurnResult(
                handled=True,
                reply_text="Perfeito! Me diga quais sabores de *Pizza Grande* (e bebidas, se quiser) você deseja hoje e o horário de retirada no balcão.",
                next_funnel_status="EM_ATENDIMENTO",
            )

        return None

    def _apply_extracted_pickup_time(
        self,
        lead: LeadRecord,
        draft: dict[str, Any],
        time_ext: dict[str, Any],
        now: datetime,
    ) -> VerticalTurnResult:
        val = self._validate_pickup_time(time_ext, now)
        if not val["valid"]:
            return VerticalTurnResult(
                handled=True,
                reply_text=str(val["message"]),
                next_funnel_status="AGUARDANDO_HORARIO",
                allowed_extra_prices=self._collect_allowed_prices(draft),
            )
        draft["pickup_time"] = val["normalized_time"]
        draft["pickup_date"] = self._local_date_str(now)
        return self._advance_order_draft(lead, draft, now)

    def _local_info(self, now: datetime) -> tuple[str, int, int]:
        tz = ZoneInfo(self.config.timezone)
        now_utc = now if now.tzinfo else now.replace(tzinfo=UTC)
        local_dt = now_utc.astimezone(tz)
        date_str = local_dt.strftime("%Y-%m-%d")
        day_of_week = (local_dt.weekday() + 1) % 7
        time_minutes = local_dt.hour * 60 + local_dt.minute
        return date_str, day_of_week, time_minutes

    def _local_date_str(self, now: datetime) -> str:
        return self._local_info(now)[0]

    @staticmethod
    def _hhmm_to_minutes(hhmm: str) -> int:
        h, m = hhmm.split(":")
        return int(h) * 60 + int(m)

    def _compute_available_pickup_slots(self, now: datetime) -> list[str]:
        _, day_of_week, time_minutes = self._local_info(now)
        schedule = next((s for s in self.config.opening_hours if s.day_of_week == day_of_week), None)
        if not schedule or not schedule.is_open:
            return []
        open_m = self._hhmm_to_minutes(schedule.open_time)
        last_m = self._hhmm_to_minutes(schedule.last_pickup_time)
        interval = self.config.commercial_rules.pickup_slot_interval_minutes
        earliest = max(open_m, time_minutes + self.config.commercial_rules.min_prep_lead_minutes)
        rounded_start = ((earliest + interval - 1) // interval) * interval
        return [f"{t // 60:02d}:{t % 60:02d}" for t in range(rounded_start, last_m + 1, interval)]

    def _extract_pickup_time(self, normalized: str) -> dict[str, Any]:
        rel = re.search(r"\b(?:em|daqui|daqui a)\s+(\d{1,3})\s*(?:min|minuto|minutos)\b", normalized)
        if rel:
            return {"found": True, "is_relative_minutes": int(rel.group(1))}

        matches: list[str] = []
        invalid_matches: list[str] = []

        for m in re.finditer(r"\b(\d{1,2})[:h](\d{2})\b", normalized):
            h, min_val = int(m.group(1)), int(m.group(2))
            if h > 23 or min_val > 59:
                invalid_matches.append(f"{m.group(1)}:{m.group(2)}")
            else:
                matches.append(f"{h:02d}:{min_val:02d}")

        for m in re.finditer(
            r"\b(?:as|para|para as|retirar as|retirada as|retirar|retirada)\s+(\d{1,2})\s*(?:h|hora|horas)?(?=\s|$|[.,!?])",
            normalized,
        ):
            after_idx = m.end()
            next_char = normalized[after_idx : after_idx + 1]
            if next_char == ":" or next_char.isdigit():
                continue
            h = int(m.group(1))
            if h > 23:
                invalid_matches.append(f"{m.group(1)}:00")
            else:
                formatted = f"{h:02d}:00"
                if formatted not in matches:
                    matches.append(formatted)

        for m in re.finditer(r"\b(\d{1,2})h(?=\s|$|[.,!?])", normalized):
            h = int(m.group(1))
            if h > 23:
                invalid_matches.append(f"{m.group(1)}:00")
            else:
                formatted = f"{h:02d}:00"
                if formatted not in matches:
                    matches.append(formatted)

        if invalid_matches:
            return {"found": True, "invalid_format_str": invalid_matches[0]}

        unique = list(dict.fromkeys(matches))
        if len(unique) > 1:
            return {"found": True, "multiple_conflicting_times": unique}
        if len(unique) == 1:
            return {"found": True, "raw_time_str": unique[0]}
        return {"found": False}

    def _validate_pickup_time(self, extraction: dict[str, Any], now: datetime) -> dict[str, Any]:
        _, day_of_week, local_minutes = self._local_info(now)
        schedule = next((s for s in self.config.opening_hours if s.day_of_week == day_of_week), None)
        slots = self._compute_available_pickup_slots(now)

        if not schedule or not schedule.is_open:
            day_label = schedule.day_label if schedule else "neste dia"
            return {
                "valid": False,
                "message": f"Hoje ({day_label}) não estamos abertos para retirada no balcão ([PREENCHER: confirmar dias de funcionamento]).",
            }

        if extraction.get("invalid_format_str"):
            slot_msg = f"Horários disponíveis: {', '.join(slots[:4])}." if slots else ""
            return {
                "valid": False,
                "message": (
                    f'O horário "{extraction["invalid_format_str"]}" não é válido. '
                    f"Nosso funcionamento hoje vai das {schedule.open_time} às {schedule.close_time} "
                    f"(última retirada às {schedule.last_pickup_time}). {slot_msg}"
                ).strip(),
            }

        if "is_relative_minutes" in extraction:
            target_minutes = local_minutes + int(extraction["is_relative_minutes"])
            normalized_time = f"{(target_minutes // 60) % 24:02d}:{target_minutes % 60:02d}"
        elif extraction.get("raw_time_str"):
            normalized_time = str(extraction["raw_time_str"])
            target_minutes = self._hhmm_to_minutes(normalized_time)
        else:
            return {
                "valid": False,
                "message": "Não consegui entender o horário de retirada. Pode informar no formato HH:mm (ex: 20:30)?",
            }

        open_m = self._hhmm_to_minutes(schedule.open_time)
        last_m = self._hhmm_to_minutes(schedule.last_pickup_time)
        if target_minutes < open_m or target_minutes > last_m:
            slot_msg = (
                f"Temos horários disponíveis às: {', '.join(slots[:4])}. Qual prefere?"
                if slots
                else "Hoje já encerramos as janelas de retirada."
            )
            return {
                "valid": False,
                "message": (
                    f"O horário {normalized_time} está fora do nosso expediente de retirada hoje "
                    f"({schedule.open_time} às {schedule.last_pickup_time}, fechamento {schedule.close_time}). {slot_msg}"
                ),
            }

        lead_min = self.config.commercial_rules.min_prep_lead_minutes
        if target_minutes < local_minutes + lead_min:
            slot_msg = (
                f"Os próximos horários disponíveis são: {', '.join(slots[:4])}. Qual prefere?"
                if slots
                else "Hoje já não há mais janelas disponíveis."
            )
            return {
                "valid": False,
                "message": (
                    f"Para {normalized_time} não dá tempo de assar no ponto certo — nosso tempo mínimo de preparo "
                    f"é de {lead_min} minutos. {slot_msg}"
                ),
            }

        return {"valid": True, "normalized_time": normalized_time}

    def _find_modifier_by_id(self, mod_id: str | None) -> CatalogModifier | None:
        if not mod_id:
            return None
        return next((m for m in self.config.catalog.modifiers if m.id == mod_id), None)

    def _is_delivery_inquiry(self, normalized: str) -> bool:
        return bool(
            re.search(
                r"\b(delivery|entregam|entrega|entregar|motoboy|manda (aqui|em casa)|receber em casa|levar em casa|taxa de entrega|frete)\b",
                normalized,
            )
        )

    def _is_online_payment_inquiry(self, normalized: str) -> bool:
        return bool(
            re.search(
                r"\b(pix|link de pagamento|pagar online|pagamento online|pagar pelo app|pagar no app|picpay|mercado pago|transferencia|pagar adiantado)\b",
                normalized,
            )
        )

    def _build_stone_only_reply(self) -> str:
        return (
            "Não trabalhamos com Pix nem pagamento online/app — o pagamento é feito "
            f"*somente na maquininha Stone, na hora da retirada no balcão* ({self.config.commercial_rules.accepted_payment_methods_text})."
        )

    def _build_menu_reply(self) -> str:
        trad = "\n".join(
            f"• {f.name} — {format_brl(f.price_brl)}"
            for f in self.config.catalog.items
            if f.available and f.category == "TRADICIONAL"
        )
        esp = "\n".join(
            f"• {f.name} — {format_brl(f.price_brl)}"
            for f in self.config.catalog.items
            if f.available and f.category == "ESPECIAL"
        )
        doces = "\n".join(
            f"• {f.name} — {format_brl(f.price_brl)}"
            for f in self.config.catalog.items
            if f.available and f.category == "DOCE"
        )
        bordas = ", ".join(
            f"{m.name} (+{format_brl(m.price_brl)})"
            for m in self.config.catalog.modifiers
            if m.available and m.kind == "CRUST"
        )
        bebidas = "\n".join(
            f"• {b.name} — {format_brl(b.price_brl)}"
            for b in self.config.catalog.beverages
            if b.available
        )
        return (
            f"🍕 *Cardápio Retirada no Balcão — {self.config.brand_name}*\n"
            f"Tamanho: *{self.config.catalog.size_label} ({self.config.catalog.slices_label})* — inteira ou meio-a-meio\n\n"
            f"*Tradicionais:*\n{trad}\n\n"
            f"*Especiais:*\n{esp}\n\n"
            f"*Doces:*\n{doces}\n\n"
            f"*Bordas recheadas:* {bordas}\n\n"
            f"*Bebidas:*\n{bebidas}\n\n"
            f"📍 *Somente retirada no balcão* ({self.config.address})\n"
            "💳 *Pagamento somente na maquininha Stone na retirada*\n\n"
            "Observação: valores e itens de referência cadastrados para validação ([PREENCHER]). Me diga o que deseja pedir e o horário de retirada!"
        )

    def _build_order_summary_reply(self, draft: dict[str, Any]) -> str:
        lines: list[str] = []
        total = 0.0
        for p in draft["pizzas"]:
            flavors = p["flavors"]
            label = (
                f"Meio {flavors[0]['name']} / Meio {flavors[1]['name']}"
                if len(flavors) == 2
                else flavors[0]["name"]
            )
            parts = [f"{p['quantity']}x Pizza Grande ({label})"]
            if p.get("crust"):
                parts.append(f"c/ {p['crust']['name']}")
            if p.get("addons"):
                parts.append("+ " + ", ".join(a["name"] for a in p["addons"]))
            if p.get("notes"):
                parts.append(f"[Obs: {p['notes']}]")
            line_total = round(float(p["unit_price_brl"]) * int(p["quantity"]), 2)
            total += line_total
            lines.append(f"• {' '.join(parts)} — {format_brl(line_total)}")

        for b in draft["beverages"]:
            line_total = round(float(b["unit_price_brl"]) * int(b["quantity"]), 2)
            total += line_total
            lines.append(f"• {b['quantity']}x {b['name']} — {format_brl(line_total)}")

        return (
            "Confira o resumo do seu pedido para *retirada no balcão*:\n\n"
            f"{chr(10).join(lines)}\n\n"
            f"*Total:* {format_brl(total)}\n"
            f"*Horário de retirada:* {draft['pickup_time']}\n"
            f"*Local:* {self.config.address}\n"
            "*Pagamento:* Somente na maquininha Stone, no balcão na retirada.\n\n"
            "Posso confirmar o pedido? Responda *Sim* para enviar para a cozinha ou me diga se deseja alterar algo."
        )

    def _pick_media_key_for_text(self, normalized: str) -> str:
        for item in self.config.catalog.items:
            if not item.available or not item.media_asset_key:
                continue
            for alias in item.aliases:
                if _whole_word_re(alias).search(normalized):
                    return item.media_asset_key
        return "catalog_highlight"

    def _has_explicit_order_verb(self, normalized: str) -> bool:
        return bool(
            re.search(
                r"\b(quero|queria|gostaria|manda|faz|fazer|pedir|me ve|bota|coloca|adiciona|pedido de)\b",
                normalized,
            )
        )

    def _has_concrete_catalog_item(self, normalized: str) -> bool:
        for item in self.config.catalog.items:
            for alias in item.aliases:
                if _whole_word_re(alias).search(normalized):
                    return True
        for bev in self.config.catalog.beverages:
            for alias in bev.aliases:
                if _whole_word_re(alias).search(normalized):
                    return True
        return False

    def _has_order_items_in_text(self, normalized: str) -> bool:
        return self._has_concrete_catalog_item(normalized) or bool(
            re.search(r"\b(pizza|coca|guarana|agua|borda)\b", normalized)
        )

    def _detect_contradiction(self, normalized: str) -> dict[str, Any] | None:
        if re.search(r"\bsem cebola\b", normalized) and re.search(
            r"\b(com cebola|bastante cebola|muita cebola|cebola extra|cebola normal)\b", normalized
        ):
            return {
                "options": ["sem cebola", "com cebola"],
                "question": 'Notei uma observação contraditória sobre a cebola ("sem cebola" e "com cebola"). Você prefere sua pizza *sem cebola* ou *com cebola*?',
            }
        if re.search(r"\bsem borda\b", normalized) and re.search(
            r"\bborda (de )?(catupiry|cheddar|cream cheese|chocolate)\b", normalized
        ):
            return {
                "options": ["sem borda", "com borda recheada"],
                "question": 'Ficou um pouco confuso sobre a borda ("sem borda" e "borda recheada"). Você quer *sem borda recheada* ou *com borda recheada*?',
            }
        if re.search(r"\bsem queijo\b", normalized) and re.search(
            r"\b(quatro queijos|4 queijos|mussarela extra|queijo extra)\b", normalized
        ):
            return {
                "options": ["sem queijo", "com queijo normal/extra"],
                "question": 'Você mencionou "sem queijo" junto com um sabor/adicional à base de queijo. Como prefere montar essa pizza?',
            }
        return None

    def _detect_invalid_quantity(self, normalized: str) -> dict[str, Any] | None:
        pattern = re.compile(
            r"(?:^|[\s:])(-?\d+)\s*(pizza|pizzas|grande|grandes|coca|cocas|guarana|guaranas|agua|aguas|refrigerante|refrigerantes)\b"
        )
        max_items = self.config.commercial_rules.max_items_per_order
        for m in pattern.finditer(normalized):
            qty = int(m.group(1))
            if qty <= 0:
                return {
                    "message": f"A quantidade ({qty}) precisa ser de pelo menos 1 unidade. Quantas unidades você gostaria de pedir?",
                    "escalate_out_of_menu": False,
                    "qty": qty,
                }
            if qty > max_items:
                return {
                    "message": f"Para pedidos acima de {max_items} itens/pizzas ({qty} solicitados), nossa equipe atende pessoalmente para combinar forno e retirada.",
                    "escalate_out_of_menu": True,
                    "qty": qty,
                }
        if re.search(r"\bzero\s+(pizza|pizzas|coca|guarana)\b", normalized):
            return {
                "message": "A quantidade precisa ser de pelo menos 1 unidade. Qual item e quantidade você gostaria?",
                "escalate_out_of_menu": False,
                "qty": 0,
            }
        return None

    def _detect_unsupported_size(self, normalized: str) -> str | None:
        m = re.search(r"\b(broto|brotinho|pequena|media|gigante|familia)\b", normalized)
        return m.group(1) if m else None

    def _parse_order_request(self, normalized: str) -> dict[str, Any]:
        remaining = normalized
        beverages = self._match_beverages(remaining)
        remaining = self._strip_matched_beverages(remaining)

        ambiguous_bev: str | None = None
        if not beverages:
            if re.search(r"\bcoca(?:\s*-?\s*cola)?\b", remaining):
                ambiguous_bev = "COCA"
                remaining = re.sub(r"\bcoca(?:\s*-?\s*cola)?\b", " ", remaining)
            elif re.search(r"\bguarana\b", remaining):
                ambiguous_bev = "GUARANA"
                remaining = re.sub(r"\bguarana\b", " ", remaining)

        crust = self._match_modifier(remaining, "CRUST")
        if crust:
            remaining = self._strip_aliases(remaining, crust.aliases)

        addons = self._match_addons(remaining)
        for addon in addons:
            remaining = self._strip_aliases(remaining, addon.aliases)

        notes, remaining = self._extract_and_strip_notes(remaining)
        remaining = re.sub(
            r"\b(?:para\s+)?(?:retirar|retirada)\s+(?:no\s+balcao\s+)?(?:as|para)?\s*\d{1,2}[:h]?\d{0,2}\b",
            " ",
            remaining,
        )
        remaining = re.sub(r"\b\d{1,2}[:h]\d{2}\b|\b\d{1,2}h\b", " ", remaining)
        remaining = re.sub(r"\s+", " ", remaining).strip()

        explicit_multi = re.search(r"\b(2|duas|3|tres)\s+pizzas?\b", remaining)
        clause_splitters = re.compile(r"\b(?:uma\s+(?:de|meio)|e\s+uma\s+(?:de|meio)|e\s+outra\s+(?:de|meio))\b")
        if explicit_multi or clause_splitters.search(remaining):
            multi_pizzas = self._parse_multi_pizza_text(remaining, crust, addons, notes)
            if multi_pizzas:
                return {"pizzas": multi_pizzas, "beverages": beverages, "ambiguous_beverage": ambiguous_bev}

        matched_flavors, leftovers = self._extract_flavors_longest_first(remaining)
        if not matched_flavors:
            if ambiguous_bev:
                return {"pizzas": [], "beverages": beverages, "ambiguous_beverage": ambiguous_bev}
            if beverages:
                return {"pizzas": [], "beverages": beverages}
            unknown = self._detect_unknown_item_name(normalized)
            if unknown:
                return {"pizzas": [], "beverages": [], "unknown_item_text": unknown}
            return {"pizzas": [], "beverages": []}

        has_half_ind = bool(re.search(r"\b(meio|meia|metade|1/2|meio a meio|meio-a-meio)\b", remaining))
        unknown_comb = self._detect_unknown_item_name(leftovers)
        if unknown_comb:
            return {"pizzas": [], "beverages": [], "unknown_item_text": unknown_comb}

        if len(matched_flavors) == 1:
            if has_half_ind:
                half_unknown = re.search(r"\b(?:meio|meia|metade|1/2)\s+(?:de\s+)?([a-z]{4,24})", leftovers)
                suspect = half_unknown.group(1) if half_unknown else None
                if suspect and suspect not in (
                    "meio", "meia", "metade", "pizza", "grande", "borda", "cebola", "para", "retirar", "retirada"
                ):
                    return {"pizzas": [], "beverages": [], "unknown_item_text": f"sabor {suspect}"}

            qty = self._extract_single_pizza_quantity(remaining)
            fl = matched_flavors[0]
            unit_price = self._compute_pizza_unit_price(fl, None, crust, addons)
            return {
                "pizzas": [
                    {
                        "id": f"item-{uuid.uuid4().hex[:8]}",
                        "quantity": qty,
                        "flavors": [{"id": fl.id, "name": fl.name, "fraction": 1}],
                        "crust": {"id": crust.id, "name": crust.name, "unit_price_brl": crust.price_brl} if crust else None,
                        "addons": [{"id": a.id, "name": a.name, "unit_price_brl": a.price_brl} for a in addons],
                        "notes": notes,
                        "unit_price_brl": unit_price,
                    }
                ],
                "beverages": beverages,
                "ambiguous_beverage": ambiguous_bev,
            }

        if len(matched_flavors) == 2 and has_half_ind:
            qty = self._extract_single_pizza_quantity(remaining)
            fa, fb = matched_flavors[0], matched_flavors[1]
            unit_price = self._compute_pizza_unit_price(fa, fb, crust, addons)
            return {
                "pizzas": [
                    {
                        "id": f"item-{uuid.uuid4().hex[:8]}",
                        "quantity": qty,
                        "flavors": [
                            {"id": fa.id, "name": fa.name, "fraction": 0.5},
                            {"id": fb.id, "name": fb.name, "fraction": 0.5},
                        ],
                        "crust": {"id": crust.id, "name": crust.name, "unit_price_brl": crust.price_brl} if crust else None,
                        "addons": [{"id": a.id, "name": a.name, "unit_price_brl": a.price_brl} for a in addons],
                        "notes": notes,
                        "unit_price_brl": unit_price,
                    }
                ],
                "beverages": beverages,
                "ambiguous_beverage": ambiguous_bev,
            }

        return {
            "pizzas": [],
            "beverages": beverages,
            "ambiguous_split": {
                "flavors": matched_flavors,
                "crust": crust,
                "addons": addons,
                "notes": notes,
            },
            "ambiguous_beverage": ambiguous_bev,
        }

    def _parse_multi_pizza_text(
        self,
        remaining: str,
        shared_crust: CatalogModifier | None,
        shared_addons: list[CatalogModifier],
        shared_notes: str | None,
    ) -> list[dict[str, Any]]:
        segments = [
            s.strip()
            for s in re.split(r"\s*(?:,|;|\+|\be\s+(?=uma|outra|1\s+pizza|meio|metade))\s*", remaining)
            if s.strip()
        ]
        pizzas: list[dict[str, Any]] = []

        if len(segments) == 1:
            qty_m = re.search(r"\b(2|duas|3|tres)\s+pizzas?\b", remaining)
            matched_flavors, _ = self._extract_flavors_longest_first(remaining)
            if qty_m and len(matched_flavors) == 1:
                qty = self._parse_word_or_number_qty(qty_m.group(1))
                fl = matched_flavors[0]
                pizzas.append(
                    {
                        "id": f"item-{uuid.uuid4().hex[:8]}",
                        "quantity": qty,
                        "flavors": [{"id": fl.id, "name": fl.name, "fraction": 1}],
                        "crust": {"id": shared_crust.id, "name": shared_crust.name, "unit_price_brl": shared_crust.price_brl} if shared_crust else None,
                        "addons": [{"id": a.id, "name": a.name, "unit_price_brl": a.price_brl} for a in shared_addons],
                        "notes": shared_notes,
                        "unit_price_brl": self._compute_pizza_unit_price(fl, None, shared_crust, shared_addons),
                    }
                )
                return pizzas

        for seg in segments:
            matched_flavors, _ = self._extract_flavors_longest_first(seg)
            if not matched_flavors:
                continue
            is_half = bool(re.search(r"\b(meio|meia|metade|1/2)\b", seg))
            if len(matched_flavors) == 2 and is_half:
                fa, fb = matched_flavors[0], matched_flavors[1]
                pizzas.append(
                    {
                        "id": f"item-{uuid.uuid4().hex[:8]}",
                        "quantity": 1,
                        "flavors": [
                            {"id": fa.id, "name": fa.name, "fraction": 0.5},
                            {"id": fb.id, "name": fb.name, "fraction": 0.5},
                        ],
                        "crust": {"id": shared_crust.id, "name": shared_crust.name, "unit_price_brl": shared_crust.price_brl} if shared_crust else None,
                        "addons": [{"id": a.id, "name": a.name, "unit_price_brl": a.price_brl} for a in shared_addons],
                        "notes": shared_notes,
                        "unit_price_brl": self._compute_pizza_unit_price(fa, fb, shared_crust, shared_addons),
                    }
                )
            else:
                for fl in matched_flavors:
                    pizzas.append(
                        {
                            "id": f"item-{uuid.uuid4().hex[:8]}",
                            "quantity": 1,
                            "flavors": [{"id": fl.id, "name": fl.name, "fraction": 1}],
                            "crust": {"id": shared_crust.id, "name": shared_crust.name, "unit_price_brl": shared_crust.price_brl} if shared_crust else None,
                            "addons": [{"id": a.id, "name": a.name, "unit_price_brl": a.price_brl} for a in shared_addons],
                            "notes": shared_notes,
                            "unit_price_brl": self._compute_pizza_unit_price(fl, None, shared_crust, shared_addons),
                        }
                    )
        return pizzas

    def _extract_flavors_longest_first(self, text: str) -> tuple[list[CatalogItem], str]:
        working = text
        all_aliases: list[tuple[str, CatalogItem]] = []
        for item in self.config.catalog.items:
            if not item.available:
                continue
            for alias in item.aliases:
                all_aliases.append((normalize_text_for_matching(alias), item))
        all_aliases.sort(key=lambda x: len(x[0]), reverse=True)

        seen_ids: set[str] = set()
        found_pairs: list[tuple[int, CatalogItem]] = []
        for alias, item in all_aliases:
            regex = _whole_word_re(alias)
            m = regex.search(working)
            if m:
                if item.id not in seen_ids:
                    seen_ids.add(item.id)
                    found_pairs.append((m.start(), item))
                working = regex.sub(r"\1§", working)

        found_pairs.sort(key=lambda x: x[0])
        return [p[1] for p in found_pairs], re.sub(r"\s+", " ", working).strip()

    def _match_modifier(self, normalized: str, kind: str) -> CatalogModifier | None:
        for mod in self.config.catalog.modifiers:
            if not mod.available or mod.kind != kind:
                continue
            for alias in mod.aliases:
                if _whole_word_re(alias).search(normalized):
                    return mod
        return None

    def _match_addons(self, normalized: str) -> list[CatalogModifier]:
        matched: list[CatalogModifier] = []
        for mod in self.config.catalog.modifiers:
            if not mod.available or mod.kind != "ADDON":
                continue
            for alias in mod.aliases:
                if _whole_word_re(alias).search(normalized):
                    matched.append(mod)
                    break
        return matched

    def _match_beverages(self, normalized: str) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        sorted_bevs = sorted(
            [b for b in self.config.catalog.beverages if b.available],
            key=lambda b: max(len(a) for a in b.aliases),
            reverse=True,
        )
        working = normalized
        for bev in sorted_bevs:
            for alias in bev.aliases:
                regex = re.compile(
                    rf"(?:(\d+|uma|um|duas|dois)\s+)?{re.escape(normalize_text_for_matching(alias))}(?=$|[^a-z0-9])"
                )
                m = regex.search(working)
                if m:
                    qty = self._parse_word_or_number_qty(m.group(1))
                    items.append(self._to_draft_beverage(bev, qty))
                    working = working.replace(m.group(0), " ", 1)
                    break
        return items

    def _strip_matched_beverages(self, normalized: str) -> str:
        working = normalized
        all_aliases = sorted(
            [a for b in self.config.catalog.beverages for a in b.aliases],
            key=len,
            reverse=True,
        )
        for alias in all_aliases:
            working = _whole_word_re(alias).sub(" ", working)
        return re.sub(r"\s+", " ", working).strip()

    def _strip_aliases(self, text: str, aliases: list[str]) -> str:
        working = text
        for alias in sorted(aliases, key=len, reverse=True):
            working = _whole_word_re(alias).sub(" ", working)
        return re.sub(r"\s+", " ", working).strip()

    def _extract_and_strip_notes(self, normalized: str) -> tuple[str | None, str]:
        patterns = [
            r"\bsem cebola\b",
            r"\bsem azeitona\b",
            r"\bsem oregano\b",
            r"\bsem pimentao\b",
            r"\bsem tomate\b",
            r"\bbem assad[ao]\b",
            r"\bpouco assad[ao]\b",
            r"\bmassa fina\b",
            r"\bcortad[ao] em \d+\b",
            r"\bcapricha(?:r)? no oregano\b",
        ]
        found: list[str] = []
        working = normalized
        for pat in patterns:
            m = re.search(pat, working)
            if m:
                found.append(m.group(0))
                working = re.sub(pat, " ", working)
        return (", ".join(found) if found else None), re.sub(r"\s+", " ", working).strip()

    def _extract_single_pizza_quantity(self, normalized: str) -> int:
        m = re.search(r"\b(\d+|uma|duas|tres)\s+(?:pizza|pizzas|grande|grandes)\b", normalized)
        return self._parse_word_or_number_qty(m.group(1)) if m else 1

    @staticmethod
    def _parse_word_or_number_qty(token: str | None) -> int:
        if not token:
            return 1
        if token in ("um", "uma"):
            return 1
        if token in ("dois", "duas"):
            return 2
        if token == "tres":
            return 3
        try:
            val = int(token)
            return val if val > 0 else 1
        except ValueError:
            return 1

    def _compute_pizza_unit_price(
        self,
        item_a: CatalogItem,
        item_b: CatalogItem | None,
        crust: CatalogModifier | None,
        addons: list[CatalogModifier],
    ) -> float:
        price = (
            calculate_half_and_half_price(
                item_a, item_b, self.config.catalog.half_and_half_pricing_rule
            )
            if item_b is not None
            else item_a.price_brl
        )
        if crust:
            price += crust.price_brl
        for addon in addons:
            price += addon.price_brl
        return round(price, 2)

    @staticmethod
    def _to_draft_beverage(bev: CatalogBeverage, qty: int) -> dict[str, Any]:
        return {
            "id": f"item-{uuid.uuid4().hex[:8]}",
            "beverage_id": bev.id,
            "name": bev.name,
            "quantity": qty,
            "unit_price_brl": bev.price_brl,
        }

    def _detect_unknown_item_name(self, normalized: str) -> str | None:
        non_pizza = [
            "hamburguer", "x-bacon", "x-tudo", "sushi", "temaki", "lasanha",
            "macarrao", "esfiha", "pastel", "batata frita", "acai", "sorvete",
            "calzone", "cerveja", "chopp",
        ]
        for item in non_pizza:
            if _whole_word_re(item).search(normalized):
                return item

        m_pizza = re.search(r"\bpizza(?:\s+grande)?\s+de\s+([a-z0-9\s]{3,28})", normalized)
        if m_pizza:
            candidate = re.sub(
                r"\b(?:para|retirar|retirada|com|sem|as|no|balcao)\b.*$",
                "",
                m_pizza.group(1),
            ).strip()
            if len(candidate) >= 3:
                return f"pizza de {candidate}"

        if self._has_explicit_order_verb(normalized):
            m_verb = re.search(r"\b(?:quero|queria|manda|pedir)\s+(?:um|uma|1)\s+([a-z]{4,20})", normalized)
            if m_verb:
                word = m_verb.group(1)
                if word not in ("pizza", "grande", "cardapio", "menu", "pedido", "sabor", "refrigerante"):
                    return word
        return None
