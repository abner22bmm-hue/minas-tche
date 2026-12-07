"""Motor de IA com eficiência de tokens: sumarização progressiva de contexto, prompt enxuto e validação pós-LLM."""

from __future__ import annotations

import http.client
import json
import logging
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Protocol

from rov_core.config import CatalogItem, VerticalConfig
from rov_core.guardrails import GuardrailsEngine
from rov_core.persistence import ConversationMessage, LeadRecord, SQLiteStorage
from rov_core.phone import normalize_text_for_matching

logger = logging.getLogger(__name__)


class LLMProviderError(RuntimeError):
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


def estimate_tokens(text: str) -> int:
    """Estimativa rápida e determinística (~4 chars/token em PT-BR)."""
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)


@dataclass(slots=True)
class PromptPayload:
    system_prompt: str
    context_summary: str
    recent_messages: list[dict[str, str]]
    relevant_catalog_ids: list[str]
    estimated_total_tokens: int
    tokens_saved_by_compression: int


class LLMProvider(Protocol):
    def generate(
        self,
        *,
        system_prompt: str,
        context_summary: str,
        recent_messages: list[dict[str, str]],
        user_message: str,
        max_tokens: int,
        temperature: float,
    ) -> str: ...


class DeterministicFallbackProvider:
    """Provedor seguro offline (zero custo de API externa) usado em fallback ou modo determinístico."""

    def __init__(self, config: VerticalConfig) -> None:
        self.config = config

    def generate(
        self,
        *,
        system_prompt: str,
        context_summary: str,
        recent_messages: list[dict[str, str]],
        user_message: str,
        max_tokens: int = 220,
        temperature: float = 0.0,
    ) -> str:
        rules_hint = (
            self.config.commercial_rules.extra_rules_summary[0]
            if self.config.commercial_rules.extra_rules_summary
            else self.config.commercial_rules.fulfillment_mode
        )
        return (
            f"Aqui no *{self.config.brand_name}* trabalhamos com *{self.config.catalog.size_label}* "
            f"({rules_hint}; {self.config.commercial_rules.accepted_payment_methods_text}). "
            f"Pode me dizer quais itens deseja ou pedir o *cardápio*?"
        )


class OpenAICompatibleLLMProvider:
    """Cliente HTTP via stdlib urllib para APIs compatíveis com OpenAI Chat Completions com retry e telemetria."""

    def __init__(
        self,
        *,
        model: str,
        api_base_url: str,
        api_key: str,
        timeout_seconds: float = 12.0,
        max_retries: int = 2,
        backoff_base_seconds: float = 0.25,
    ) -> None:
        cleaned_key = (api_key or "").strip()
        if not cleaned_key or "[PREENCHER" in cleaned_key:
            raise LLMProviderError(
                "API key do provedor LLM ausente ou com placeholder [PREENCHER].",
                retryable=False,
            )
        self.model = model
        self.api_base_url = api_base_url.rstrip("/")
        self.api_key = cleaned_key
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.backoff_base_seconds = backoff_base_seconds
        self.last_usage: dict[str, int] = {}

    def generate(
        self,
        *,
        system_prompt: str,
        context_summary: str,
        recent_messages: list[dict[str, str]],
        user_message: str,
        max_tokens: int = 240,
        temperature: float = 0.2,
    ) -> str:
        self.last_usage = {}
        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
        if context_summary:
            messages.append(
                {
                    "role": "system",
                    "content": f"Resumo do histórico anterior:\n{context_summary}",
                }
            )
        messages.extend(recent_messages)
        messages.append({"role": "user", "content": user_message})

        body = json.dumps(
            {
                "model": self.model,
                "messages": messages,
                "max_tokens": max_tokens,
                "temperature": temperature,
            },
            ensure_ascii=False,
        ).encode("utf-8")

        attempts = 0
        last_err: LLMProviderError | None = None
        while attempts <= self.max_retries:
            attempts += 1
            req = urllib.request.Request(
                f"{self.api_base_url}/chat/completions",
                data=body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self.api_key}",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                choices = data.get("choices")
                if not isinstance(choices, list) or not choices:
                    raise LLMProviderError(
                        "Resposta do LLM sem array choices válido.", retryable=False
                    )
                msg = choices[0].get("message") or {}
                content = msg.get("content")
                if not isinstance(content, str) or not content.strip():
                    raise LLMProviderError(
                        "Resposta do LLM veio com message.content vazio/nulo.",
                        retryable=False,
                    )
                usage = data.get("usage")
                if isinstance(usage, dict):
                    self.last_usage = {
                        "prompt_tokens": int(usage.get("prompt_tokens") or 0),
                        "completion_tokens": int(usage.get("completion_tokens") or 0),
                        "total_tokens": int(usage.get("total_tokens") or 0),
                    }
                return content.strip()
            except urllib.error.HTTPError as exc:
                raw_err = exc.read().decode("utf-8", errors="ignore")
                retryable = exc.code in (429, 500, 502, 503, 504)
                last_err = LLMProviderError(
                    f"HTTP {exc.code} no provedor LLM: {raw_err[:240]}",
                    status_code=int(exc.code),
                    retryable=retryable,
                )
                if not retryable or attempts > self.max_retries:
                    raise last_err from exc
            except (urllib.error.URLError, http.client.HTTPException, TimeoutError, json.JSONDecodeError) as exc:
                last_err = LLMProviderError(
                    f"Falha de transporte/JSON no provedor LLM: {exc}",
                    retryable=True,
                )
                if attempts > self.max_retries:
                    raise last_err from exc

            if self.backoff_base_seconds > 0:
                time.sleep(self.backoff_base_seconds * (2 ** (attempts - 1)))

        assert last_err is not None
        raise last_err


class ProgressiveContextManager:
    """Comprime turnos antigos em resumo curto para evitar crescimento quadrático de tokens."""

    def __init__(self, storage: SQLiteStorage, config: VerticalConfig) -> None:
        self.storage = storage
        self.config = config

    def compress_if_needed(self, lead: LeadRecord) -> tuple[str, list[ConversationMessage], int]:
        """Mantém apenas a janela recente sem sumarizar e compacta o histórico antigo no SQLite."""
        max_recent = self.config.llm.max_recent_messages
        summarize_threshold = self.config.llm.summarize_after_messages

        unsummarized = self.storage.get_messages(lead.phone, include_summarized=False)
        if len(unsummarized) <= summarize_threshold:
            recent = unsummarized[-max_recent:]
            all_msgs = self.storage.get_messages(lead.phone, include_summarized=True)
            total_raw_tokens = sum(m.token_estimate or estimate_tokens(m.text) for m in all_msgs)
            active_tokens = estimate_tokens(lead.context_summary) + sum(
                m.token_estimate or estimate_tokens(m.text) for m in recent
            )
            return lead.context_summary, recent, max(0, total_raw_tokens - active_tokens)

        to_compress = unsummarized[:-max_recent]
        recent = unsummarized[-max_recent:]

        compact_facts: list[str] = []
        if lead.context_summary:
            compact_facts.append(lead.context_summary)

        customer_snippets = [
            m.text.strip().replace("\n", " ")[:90]
            for m in to_compress
            if m.role == "CUSTOMER" and m.text.strip()
        ]
        if customer_snippets:
            joined = " | ".join(customer_snippets[-3:])
            compact_facts.append(f"Cliente mencionou: {joined}")
        if lead.interested_products:
            compact_facts.append(f"Interesses: {', '.join(lead.interested_products[:4])}")
        if lead.objections:
            compact_facts.append(f"Objeções: {', '.join(lead.objections[:3])}")
        if lead.draft_state.get("pickup_time"):
            compact_facts.append(f"Horário desejado: {lead.draft_state['pickup_time']}")

        new_summary = " ; ".join(dict.fromkeys(compact_facts))[:380]
        lead.context_summary = new_summary
        self.storage.save_lead(lead)
        self.storage.mark_messages_summarized([m.id for m in to_compress])

        all_msgs = self.storage.get_messages(lead.phone, include_summarized=True)
        total_raw_tokens = sum(m.token_estimate or estimate_tokens(m.text) for m in all_msgs)
        active_tokens = estimate_tokens(new_summary) + sum(
            m.token_estimate or estimate_tokens(m.text) for m in recent
        )
        return new_summary, recent, max(0, total_raw_tokens - active_tokens)


class LeanPromptBuilder:
    """Constrói system prompts enxutos enviando somente os itens relevantes e respeitando o orçamento."""

    def __init__(self, config: VerticalConfig) -> None:
        self.config = config

    def select_relevant_items(self, user_message: str, lead: LeadRecord) -> list[CatalogItem]:
        norm = normalize_text_for_matching(user_message)
        matched: list[CatalogItem] = []
        seen_ids: set[str] = set()

        for item in self.config.catalog.items:
            if not item.available:
                continue
            item_name_norm = normalize_text_for_matching(item.name)
            if item.name in lead.interested_products or item_name_norm in norm:
                matched.append(item)
                seen_ids.add(item.id)
                continue
            for alias in item.aliases:
                if normalize_text_for_matching(alias) in norm:
                    matched.append(item)
                    seen_ids.add(item.id)
                    break

        limit = self.config.llm.max_catalog_items_in_prompt
        if len(matched) < limit and ("cardapio" in norm or "menu" in norm or "sabores" in norm):
            for item in self.config.catalog.items:
                if item.available and item.id not in seen_ids:
                    matched.append(item)
                    seen_ids.add(item.id)
                if len(matched) >= limit:
                    break

        return matched[:limit]

    def build(
        self,
        *,
        user_message: str,
        lead: LeadRecord,
        context_summary: str,
        recent_messages: list[ConversationMessage],
        tokens_saved: int,
    ) -> PromptPayload:
        relevant_items = self.select_relevant_items(user_message, lead)
        catalog_slice = (
            "\n".join(f"- {it.name}: R$ {it.price_brl:.2f}" for it in relevant_items)
            if relevant_items
            else "- (Envie somente os itens solicitados pelo cliente; não invente preços)"
        )
        rules_block = " | ".join(self.config.commercial_rules.extra_rules_summary)

        system_prompt = (
            f"Atendente: {self.config.tone.persona_name} ({self.config.brand_name}, {self.config.city}).\n"
            f"Tom: {self.config.tone.brand_voice_summary}\n"
            f"Regras: {rules_block}\n"
            f"Catálogo relevante (subconjunto):\n{catalog_slice}\n"
            "Responda em até 3 frases curtas. Nunca invente preços ou descontos."
        )

        recent_dicts = [
            {
                "role": "assistant" if m.role == "AI" else "user",
                "content": m.text,
            }
            for m in recent_messages
        ]

        trimmed_summary = context_summary

        def _calc_tokens() -> int:
            return (
                estimate_tokens(system_prompt)
                + estimate_tokens(trimmed_summary)
                + sum(estimate_tokens(m["content"]) for m in recent_dicts)
                + estimate_tokens(user_message)
            )

        budget = self.config.llm.max_prompt_tokens_budget
        total_tokens = _calc_tokens()

        # Enforça orçamento descartando turnos recentes mais antigos e encurtando resumo
        while total_tokens > budget and recent_dicts:
            dropped = recent_dicts.pop(0)
            tokens_saved += estimate_tokens(dropped["content"])
            total_tokens = _calc_tokens()

        if total_tokens > budget and trimmed_summary:
            excess_chars = max(0, (total_tokens - budget) * 4)
            keep_chars = max(0, len(trimmed_summary) - excess_chars)
            trimmed_summary = trimmed_summary[:keep_chars].rstrip()
            total_tokens = _calc_tokens()

        return PromptPayload(
            system_prompt=system_prompt,
            context_summary=trimmed_summary,
            recent_messages=recent_dicts,
            relevant_catalog_ids=[i.id for i in relevant_items],
            estimated_total_tokens=total_tokens,
            tokens_saved_by_compression=tokens_saved,
        )


@dataclass(slots=True)
class AIEngineMetrics:
    llm_calls: int = 0
    total_prompt_tokens_estimated: int = 0
    total_tokens_saved_by_compression: int = 0
    guardrail_blocks: int = 0
    fallback_count: int = 0
    last_error: str | None = None
    provider_prompt_tokens: int = 0
    provider_completion_tokens: int = 0
    last_prompt_payload: PromptPayload | None = field(default=None)


class AIEngine:
    """Motor de IA com orçamento de tokens + proteção determinística pós-LLM."""

    def __init__(
        self,
        *,
        config: VerticalConfig,
        storage: SQLiteStorage,
        guardrails: GuardrailsEngine,
        provider: LLMProvider | None = None,
    ) -> None:
        self.config = config
        self.storage = storage
        self.guardrails = guardrails
        self.context_manager = ProgressiveContextManager(storage, config)
        self.prompt_builder = LeanPromptBuilder(config)
        self.metrics = AIEngineMetrics()

        if provider is not None:
            self.provider: LLMProvider = provider
        else:
            api_key = os.getenv(config.llm.api_key_env_var, "").strip()
            if config.llm.enabled and api_key and "[PREENCHER" not in api_key:
                self.provider = OpenAICompatibleLLMProvider(
                    model=config.llm.model,
                    api_base_url=config.llm.api_base_url,
                    api_key=api_key,
                )
            else:
                self.provider = DeterministicFallbackProvider(config)

    def build_prompt_for_lead(self, lead: LeadRecord, user_message: str) -> PromptPayload:
        summary, recent, saved = self.context_manager.compress_if_needed(lead)
        payload = self.prompt_builder.build(
            user_message=user_message,
            lead=lead,
            context_summary=summary,
            recent_messages=recent,
            tokens_saved=saved,
        )
        self.metrics.last_prompt_payload = payload
        return payload

    def generate_safe_reply(
        self,
        *,
        lead: LeadRecord,
        user_message: str,
        allowed_extra_prices: set[float] | None = None,
    ) -> str:
        payload = self.build_prompt_for_lead(lead, user_message)
        self.metrics.llm_calls += 1
        self.metrics.total_prompt_tokens_estimated += payload.estimated_total_tokens
        self.metrics.total_tokens_saved_by_compression += payload.tokens_saved_by_compression

        try:
            candidate = self.provider.generate(
                system_prompt=payload.system_prompt,
                context_summary=payload.context_summary,
                recent_messages=payload.recent_messages,
                user_message=user_message,
                max_tokens=220,
                temperature=self.config.llm.temperature,
            )
            usage = getattr(self.provider, "last_usage", None)
            if isinstance(usage, dict):
                self.metrics.provider_prompt_tokens += int(usage.get("prompt_tokens") or 0)
                self.metrics.provider_completion_tokens += int(usage.get("completion_tokens") or 0)
        except (LLMProviderError, urllib.error.URLError, TimeoutError, KeyError, ValueError) as exc:
            self.metrics.fallback_count += 1
            self.metrics.last_error = str(exc)
            logger.warning("Fallback determinístico acionado no AIEngine: %s", exc)
            candidate = DeterministicFallbackProvider(self.config).generate(
                system_prompt=payload.system_prompt,
                context_summary=payload.context_summary,
                recent_messages=payload.recent_messages,
                user_message=user_message,
            )

        verdict = self.guardrails.validate_reply_text(
            candidate,
            allowed_extra_prices=allowed_extra_prices,
        )
        if not verdict.allowed:
            self.metrics.guardrail_blocks += 1
            if self.config.commercial_rules.fulfillment_mode == "PICKUP_ONLY":
                fulfillment_desc = "apenas com retirada no balcão"
            else:
                fulfillment_desc = (
                    self.config.commercial_rules.extra_rules_summary[0]
                    if self.config.commercial_rules.extra_rules_summary
                    else self.config.commercial_rules.fulfillment_mode
                )
            return (
                f"Aqui na *{self.config.brand_name}* trabalhamos {fulfillment_desc} "
                f"e {self.config.commercial_rules.accepted_payment_methods_text} seguindo os preços oficiais do cardápio. "
                f"Como posso ajudar no seu pedido?"
            )
        return candidate
