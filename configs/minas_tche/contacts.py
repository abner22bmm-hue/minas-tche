"""Contatos internos, credenciais [PREENCHER] Meta/Yunes e parâmetros de follow-up da Minas Tchê."""

from __future__ import annotations

import os
from dataclasses import dataclass

from rov_core.config import (
    FollowUpConfig,
    GuardrailsConfig,
    LLMConfig,
    MetaCloudConfig,
    VendorContact,
)


@dataclass(slots=True)
class YunesIntegrationConfig:
    base_url: str = "[PREENCHER: YUNES_API_BASE_URL]"
    api_key: str = "[PREENCHER: YUNES_API_KEY]"
    store_code: str = "[PREENCHER: YUNES_STORE_CODE]"
    stone_terminal_label: str = "[PREENCHER: STONE_POS_BALCAO_01]"
    timeout_ms: int = 4000
    max_retries: int = 2


MINAS_TCHE_VENDORS: dict[str, VendorContact] = {
    "lucas": VendorContact(
        id="lucas",
        name="Lucas",
        role="GESTOR",
        whatsapp_phone=os.getenv("MINAS_TCHE_LUCAS_PHONE", "5534997418649"),
        receives_sales_handoff=True,
        receives_critical_alerts=True,
        tone_profile="OPERATIONAL",
    ),
    "geison": VendorContact(
        id="geison",
        name="Geison",
        role="DONO",
        whatsapp_phone=os.getenv("MINAS_TCHE_GEISON_PHONE", "5534999000101"),
        receives_sales_handoff=False,
        receives_critical_alerts=True,
        tone_profile="EXECUTIVE",
    ),
    "taliene": VendorContact(
        id="taliene",
        name="Taliene",
        role="SOCIA",
        whatsapp_phone=os.getenv("MINAS_TCHE_TALIENE_PHONE", "5534999000103"),
        receives_sales_handoff=False,
        receives_critical_alerts=False,
        tone_profile="EXECUTIVE",
    ),
}


def build_meta_cloud_config() -> MetaCloudConfig:
    return MetaCloudConfig(
        tech_provider_name="ROV Soluções Inteligentes",
        tech_provider_app_id=os.getenv("ROV_META_APP_ID", "[PREENCHER: ROV_META_APP_ID]"),
        waba_id=os.getenv("MINAS_TCHE_WABA_ID", "[PREENCHER: MINAS_TCHE_WABA_ID]"),
        phone_number_id=os.getenv("MINAS_TCHE_PHONE_NUMBER_ID", "[PREENCHER: MINAS_TCHE_PHONE_NUMBER_ID]"),
        business_portfolio_id=os.getenv("MINAS_TCHE_BUSINESS_ID", "[PREENCHER: MINAS_TCHE_BUSINESS_ID]"),
        webhook_verify_token=os.getenv("META_WEBHOOK_VERIFY_TOKEN", "minas_tche_verify_token_dev"),
        app_secret=os.getenv("META_APP_SECRET", "minas_tche_app_secret_dev"),
        access_token=os.getenv("META_SYSTEM_USER_TOKEN", "[PREENCHER: META_SYSTEM_USER_TOKEN]"),
        graph_api_version=os.getenv("META_GRAPH_API_VERSION", "v22.0"),
        graph_api_base_url=os.getenv("META_GRAPH_API_BASE_URL", "https://graph.facebook.com"),
        coexistence_enabled=True,
        echo_pause_cooldown_minutes=45,
        include_view_once_wire_flag=False,
        handoff_alert_template_name=os.getenv(
            "META_HANDOFF_ALERT_TEMPLATE", "minas_tche_alerta_handoff_vendedor"
        ),
        media_cache_ttl_days=29,
    )


def build_followup_config() -> FollowUpConfig:
    stage2_tpl = "minas_tche_retomada_balcao_36_48h"
    recurring_tpl = "minas_tche_lembrete_recorrente"
    promo_tpl = "minas_tche_promocao_base_propria"
    return FollowUpConfig(
        enabled=True,
        stage1_delay_hours=2.0,
        stage2_delay_hours=38.0,
        stage2_min_hours=36.0,
        stage2_max_hours=48.0,
        stage2_template_name=stage2_tpl,
        recurring_template_name=recurring_tpl,
        promo_template_name=promo_tpl,
        template_language_code="pt_BR",
        approved_templates=[stage2_tpl, recurring_tpl, promo_tpl],
        recurring_trigger_time_hhmm="19:30",
        outbound_cooldown_days=7,
        stage1_waiting_time_template=(
            "{greeting} Já deixei seu pedido de {interest} separado aqui na {brand_name}. "
            "Qual horário você prefere retirar no balcão para já reservarmos o forno? "
            "({payment_text}. Caso não queira mais lembretes, responda PARAR.)"
        ),
        stage1_confirm_template=(
            "{greeting} Seu pedido de {interest} para retirada no balcão às {pickup_time} ainda aguarda "
            "só o seu *Sim* para ir para a cozinha! ({payment_text}. Responda PARAR para sair.)"
        ),
        stage1_interest_template=(
            "{greeting} Vi que você olhou {interest} aqui na {brand_name}. "
            "Quer aproveitar para deixar sua pizza grande reservada para retirada no balcão hoje? "
            "({payment_text}. Responda PARAR caso não queira lembretes.)"
        ),
        stage2_preview_template=(
            "Olá, {greeting_name}! Aqui é da {brand_name}. "
            "Seu interesse em {interest} para retirada no balcão ficou salvo por aqui ({payment_text}). "
            "Se quiser montar seu pedido hoje, é só responder! (Para sair, responda PARAR.)"
        ),
    )


def build_guardrails_config() -> GuardrailsConfig:
    return GuardrailsConfig(
        meta_window_hours=24,
        rate_limit_max_messages_per_minute=8,
        rate_limit_min_outbound_interval_seconds=30,
        max_proactive_messages_per_24h=2,
        max_clarification_turns=4,
        redact_sensitive_pii=True,
        enforce_cdc_price_check=True,
    )


def build_llm_config() -> LLMConfig:
    api_key = os.getenv("ROV_LLM_API_KEY", "").strip()
    env_enabled = os.getenv("ROV_LLM_ENABLED")
    enabled = (
        env_enabled.lower() in ("1", "true", "yes")
        if env_enabled is not None
        else (bool(api_key) and "[PREENCHER" not in api_key)
    )
    return LLMConfig(
        enabled=enabled,
        model=os.getenv("ROV_LLM_MODEL", "gpt-4o-mini"),
        api_base_url=os.getenv("ROV_LLM_API_BASE_URL", "https://api.openai.com/v1"),
        max_recent_messages=4,
        summarize_after_messages=6,
        max_prompt_tokens_budget=1000,
        max_catalog_items_in_prompt=5,
        temperature=float(os.getenv("ROV_LLM_TEMPERATURE", "0.2")),
    )


def build_yunes_config() -> YunesIntegrationConfig:
    return YunesIntegrationConfig(
        base_url=os.getenv("YUNES_API_BASE_URL", "[PREENCHER: YUNES_API_BASE_URL]"),
        api_key=os.getenv("YUNES_API_KEY", "[PREENCHER: YUNES_API_KEY]"),
        store_code=os.getenv("YUNES_STORE_CODE", "[PREENCHER: YUNES_STORE_CODE]"),
        stone_terminal_label=os.getenv("YUNES_STONE_TERMINAL", "[PREENCHER: STONE_POS_BALCAO_01]"),
        timeout_ms=4000,
        max_retries=2,
    )
