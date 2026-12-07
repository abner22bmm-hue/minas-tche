"""Filtro dinâmico de intenção de leads: Sérios (ALTO/MEDIO) vs. Curiosos (BAIXO) vs. Brincalhões/Spam."""

from __future__ import annotations

import re
from dataclasses import dataclass

from rov_core.config import VerticalConfig
from rov_core.persistence import IntentLevel, LeadRecord
from rov_core.phone import normalize_text_for_matching


@dataclass(slots=True)
class IntentClassification:
    nivel_intencao: IntentLevel
    is_serious: bool
    allow_llm: bool
    allow_followup: bool
    allow_handoff: bool
    reason: str
    economical_reply: str | None = None


class IntentFilter:
    """Classifica dinamicamente leads para proteger tokens, régua de follow-up e fila do vendedor."""

    _SPAM_LINK_OR_SCAM_RE = re.compile(
        r"\b(tigrinho|cassino|aposta esportiva|renda extra|trabalhe em casa|ganhe dinheiro|"
        r"criptomoeda|urubu do pix|emprestimo facil|clonado|sequestro)\b"
    )
    _ABSURD_PRANK_ITEM_RE = re.compile(
        r"\bpizza\s+(?:grande\s+)?(?:de\s+)?(pneu|vento|agua|pedra|tijolo|papelao|capim|areia|lixo|ferro|plastico|ouro|diamante|nada|ar)\b"
    )
    _FREEBIE_TROLL_RE = re.compile(
        r"\b(de graca|gratis pra testar|me da \d+\s+pizzas|manda um pix pra mim|me faz um pix)\b"
    )
    _ROMANTIC_OR_BOT_TROLL_RE = re.compile(
        r"\b(quer namorar|casa comigo|manda foto sua|voce e solteir[oa]|conta uma piada|canta uma musica|"
        r"quem te criou|qual seu signo|voce tem namorad[oa]|bot burro|ia burra|robo idiota)\b"
    )
    _GIBBERISH_RE = re.compile(
        r"^(?:[asdfghjklc]{5,}|[qwertyuiop]{5,}|[zxcvbnm]{5,}|[bcdfghjklmnpqrstvwxyz]{6,}|"
        r"(?:ha|he|hi|rs|kk){3,}|(.)\1{5,}|[0-9]{10,})[!?. ]*$"
    )
    _EXCESSIVE_JOKE_QTY_RE = re.compile(r"\b(\d{3,6})\s*(?:pizza|pizzas|refrigerantes?)\b")

    _CURIOUS_LOW_INTENT_RE = re.compile(
        r"\b(so olhando|so vendo|so pesquisando|so por curiosidade|talvez outro dia|"
        r"depois eu vejo|vou pensar|nao vou pedir hoje|semana que vem eu vejo)\b"
    )

    _SERIOUS_ORDER_OR_INQUIRY_RE = re.compile(
        r"\b(quero|queria|gostaria|pedir|pedido|cardapio|menu|sabores|preco|precos|valor|valores|"
        r"quanto custa|rodizio|horario|horarios|endereco|onde fica|retirar|retirada|balcao|"
        r"stone|delivery|entrega|borda|coca|guarana|agua|meio a meio|mt-\d{4}|"
        r"atrasad[oa]|veio errad[oa]|pizza fria|reclamacao|procon|gerente|atendente)\b"
    )

    _STRONG_CLOSING_RE = re.compile(
        r"\b(quero\s+(?:1|2|3|uma|duas|tres)|manda\s+(?:1|2|3|uma)|pode confirmar|sim|confirmo|"
        r"fechado|retirar as|para as \d{1,2}|reservar|falar com|atendente|orcamento|evento|aniversario)\b"
    )

    def classify(
        self,
        raw_text: str,
        lead: LeadRecord,
        config: VerticalConfig,
    ) -> IntentClassification:
        normalized = normalize_text_for_matching(raw_text)

        if not normalized:
            return IntentClassification(
                nivel_intencao="BAIXO",
                is_serious=False,
                allow_llm=False,
                allow_followup=False,
                allow_handoff=False,
                reason="Mensagem vazia ou mídia sem texto",
                economical_reply=(
                    f"Olá! No atendimento da {config.brand_name}, envie por texto o sabor ou dúvida "
                    f"para retirada no balcão."
                ),
            )

        has_catalog_match = self._matches_any_catalog_alias(normalized, config)
        has_serious_signal = bool(self._SERIOUS_ORDER_OR_INQUIRY_RE.search(normalized)) or has_catalog_match

        # 1. Sinais inequívocos de Spam / Golpe / Brincalhão sem intenção comercial real
        if self._SPAM_LINK_OR_SCAM_RE.search(normalized):
            return self._build_prank_result(config, "Spam ou conteúdo promocional externo detectado")

        if self._ABSURD_PRANK_ITEM_RE.search(normalized):
            return self._build_prank_result(config, "Pedido absurdo de brincadeira (sabor fictício)")

        if self._FREEBIE_TROLL_RE.search(normalized):
            return self._build_prank_result(config, "Solicitação jocosa de item gratuito ou Pix")

        if self._GIBBERISH_RE.match(normalized):
            return self._build_prank_result(config, "Texto sem sentido / teclado aleatório")

        if self._ROMANTIC_OR_BOT_TROLL_RE.search(normalized) and not has_catalog_match:
            return self._build_prank_result(config, "Interação de brincadeira fora do escopo comercial")

        joke_qty = self._EXCESSIVE_JOKE_QTY_RE.search(normalized)
        if joke_qty and int(joke_qty.group(1)) >= 100:
            # 100+ pizzas sem contexto de evento corporativo ou com risada é pegadinha
            if not re.search(r"\b(evento|empresa|confraternizacao|festa|casamento|escola|igreja)\b", normalized):
                return self._build_prank_result(config, f"Quantidade irreal de brincadeira ({joke_qty.group(1)} itens)")

        # Risadas repetidas sem nenhum item do cardápio nem pedido sério
        if re.search(r"\b(?:k{3,}|hahaha+|rsrsrs+|huehue+)\b", normalized) and not has_serious_signal:
            return self._build_prank_result(config, "Conversa informal/brincadeira sem intenção de compra")

        # 2. Lead curioso / baixa intenção declarada
        if self._CURIOUS_LOW_INTENT_RE.search(normalized) and not self._STRONG_CLOSING_RE.search(normalized):
            low_reply = config.tone.low_intent_reply or (
                f"Sem problemas! Quando decidir avançar com a equipe da {config.brand_name}, é só chamar aqui."
            )
            return IntentClassification(
                nivel_intencao="BAIXO",
                is_serious=False,
                allow_llm=False,
                allow_followup=False,
                allow_handoff=False,
                reason="Lead curioso ou sem intenção imediata de compra",
                economical_reply=low_reply,
            )

        # 3. Lead sério (ALTO vs MEDIO)
        if (
            self._STRONG_CLOSING_RE.search(normalized)
            or has_catalog_match
            or lead.status_funil in ("QUALIFICADO", "AGUARDANDO_HORARIO", "AGUARDANDO_CONFIRMACAO")
        ):
            return IntentClassification(
                nivel_intencao="ALTO",
                is_serious=True,
                allow_llm=True,
                allow_followup=True,
                allow_handoff=True,
                reason="Intenção comercial alta (itens, fechamento, horário ou atendimento ativo)",
            )

        return IntentClassification(
            nivel_intencao="MEDIO",
            is_serious=True,
            allow_llm=True,
            allow_followup=True,
            allow_handoff=True,
            reason="Lead engajado em atendimento receptivo",
        )

    @staticmethod
    def _matches_any_catalog_alias(normalized: str, config: VerticalConfig) -> bool:
        for item in config.catalog.items:
            if not item.available:
                continue
            for alias in item.aliases:
                norm_alias = normalize_text_for_matching(alias)
                if re.search(rf"(?:^|[^a-z0-9]){re.escape(norm_alias)}(?:$|[^a-z0-9])", normalized):
                    return True
        for bev in config.catalog.beverages:
            if not bev.available:
                continue
            for alias in bev.aliases:
                norm_alias = normalize_text_for_matching(alias)
                if re.search(rf"(?:^|[^a-z0-9]){re.escape(norm_alias)}(?:$|[^a-z0-9])", normalized):
                    return True
        return False

    @staticmethod
    def _build_prank_result(config: VerticalConfig, reason: str) -> IntentClassification:
        return IntentClassification(
            nivel_intencao="BRINCALHAO_SPAM",
            is_serious=False,
            allow_llm=False,
            allow_followup=False,
            allow_handoff=False,
            reason=reason,
            economical_reply=(
                f"Olá! Este canal da {config.brand_name} é exclusivo para pedidos de retirada no balcão "
                f"ou dúvidas sobre o cardápio. Quando quiser fazer um pedido real, estamos por aqui."
            ),
        )
