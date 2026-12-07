"""Contratos de configuração desacoplados do núcleo ROV Core (agnósticos de vertical)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal


@dataclass(slots=True)
class DailySchedule:
    day_of_week: int  # 0=Domingo .. 6=Sábado (alinhado ao calendário JS/PostgreSQL do projeto)
    day_label: str
    is_open: bool
    open_time: str
    close_time: str
    last_pickup_time: str


@dataclass(slots=True)
class MediaAsset:
    """Ativo visual mapeado no catálogo para reutilização via media_id ou link em visualização única."""

    asset_key: str
    title: str
    image_url: str
    mime_type: str = "image/jpeg"
    meta_media_id: str | None = None
    view_once: bool = True
    caption: str = ""


@dataclass(slots=True)
class CatalogItem:
    id: str
    name: str
    category: str
    price_brl: float
    description: str
    aliases: list[str]
    available: bool = True
    media_asset_key: str | None = None
    placeholder_tag: str = "[PREENCHER]"


@dataclass(slots=True)
class CatalogModifier:
    id: str
    name: str
    kind: Literal["CRUST", "ADDON"]
    price_brl: float
    aliases: list[str]
    available: bool = True
    placeholder_tag: str = "[PREENCHER]"


@dataclass(slots=True)
class CatalogBeverage:
    id: str
    name: str
    volume_label: str
    price_brl: float
    aliases: list[str]
    available: bool = True
    media_asset_key: str | None = None
    placeholder_tag: str = "[PREENCHER]"


@dataclass(slots=True)
class CatalogConfig:
    size_label: str
    slices_label: str
    half_and_half_pricing_rule: Literal["HIGHEST_FLAVOR", "AVERAGE_FLAVOR"] = "HIGHEST_FLAVOR"
    items: list[CatalogItem] = field(default_factory=list)
    modifiers: list[CatalogModifier] = field(default_factory=list)
    beverages: list[CatalogBeverage] = field(default_factory=list)
    media_assets: dict[str, MediaAsset] = field(default_factory=dict)

    def find_item_by_id(self, item_id: str) -> CatalogItem | None:
        for item in self.items:
            if item.id == item_id:
                return item
        return None

    def find_media_for_item(self, item_id: str) -> MediaAsset | None:
        item = self.find_item_by_id(item_id)
        if item and item.media_asset_key and item.media_asset_key in self.media_assets:
            return self.media_assets[item.media_asset_key]
        return self.media_assets.get("catalog_highlight")

    def all_known_prices(self) -> set[float]:
        prices: set[float] = set()
        for item in self.items:
            prices.add(round(item.price_brl, 2))
        for mod in self.modifiers:
            prices.add(round(mod.price_brl, 2))
        for bev in self.beverages:
            prices.add(round(bev.price_brl, 2))
        # Inclui combinações meio-a-meio válidas
        for i, a in enumerate(self.items):
            for b in self.items[i + 1 :]:
                if self.half_and_half_pricing_rule == "AVERAGE_FLAVOR":
                    prices.add(round((a.price_brl + b.price_brl) / 2, 2))
                else:
                    prices.add(round(max(a.price_brl, b.price_brl), 2))
        return prices


@dataclass(slots=True)
class VendorContact:
    id: str
    name: str
    role: str
    whatsapp_phone: str
    receives_sales_handoff: bool = True
    receives_critical_alerts: bool = True
    tone_profile: Literal["EXECUTIVE", "OPERATIONAL"] = "OPERATIONAL"


@dataclass(slots=True)
class ToneOfVoiceConfig:
    persona_name: str
    brand_voice_summary: str
    greeting_template: str
    low_intent_reply: str = ""
    forbidden_terms: list[str] = field(default_factory=list)
    max_reply_chars: int = 1200


@dataclass(slots=True)
class CommercialRulesConfig:
    fulfillment_mode: str  # Ex.: "PICKUP_ONLY"
    payment_mode: str  # Ex.: "STONE_ON_PICKUP"
    accepted_payment_methods_text: str
    allow_unauthorized_discounts: bool = False
    allow_delivery_promises: bool = False
    allow_online_payment_links: bool = False
    min_prep_lead_minutes: int = 25
    pickup_slot_interval_minutes: int = 15
    max_items_per_order: int = 15
    dine_in_summary: str = ""
    forbidden_claims_patterns: list[str] = field(default_factory=list)
    extra_rules_summary: list[str] = field(default_factory=list)


@dataclass(slots=True)
class MetaCloudConfig:
    tech_provider_name: str
    tech_provider_app_id: str
    waba_id: str
    phone_number_id: str
    business_portfolio_id: str
    webhook_verify_token: str
    app_secret: str
    access_token: str = "[PREENCHER: META_SYSTEM_USER_TOKEN]"
    graph_api_version: str = "v22.0"
    graph_api_base_url: str = "https://graph.facebook.com"
    coexistence_enabled: bool = True
    echo_pause_cooldown_minutes: int = 45
    # Meta WhatsApp Cloud API retorna HTTP 400 (#100) se "view_once" for enviado em "image";
    # MediaAsset.view_once atua como política lógica de prévia única em cache.
    include_view_once_wire_flag: bool = False
    handoff_alert_template_name: str = "[PREENCHER: template_meta_handoff_vendedor]"
    media_cache_ttl_days: int = 29


@dataclass(slots=True)
class FollowUpConfig:
    enabled: bool = True
    stage1_delay_hours: float = 2.0  # Estritamente < 24h (janela gratuita Meta)
    stage2_delay_hours: float = 38.0  # Janela 36h a 48h (template oficial Meta)
    stage2_min_hours: float = 36.0
    stage2_max_hours: float = 48.0
    stage2_template_name: str = "[PREENCHER: template_meta_followup_36_48h]"
    stage2_template_has_image_header: bool = True
    recurring_template_name: str = "[PREENCHER: template_meta_lembrete_recorrente]"
    promo_template_name: str = "[PREENCHER: template_meta_promocao_base]"
    template_language_code: str = "pt_BR"
    approved_templates: list[str] = field(default_factory=list)
    recurring_trigger_time_hhmm: str = "19:30"
    outbound_cooldown_days: int = 7
    stage1_waiting_time_template: str = (
        "{greeting} Deixamos separado o resumo de {interest}. "
        "Qual horário você prefere agendar na {brand_name}? "
        "({payment_text}. Se não quiser mais avisos, responda PARAR.)"
    )
    stage1_confirm_template: str = (
        "{greeting} Seu pedido ({interest}) para {pickup_time} ainda aguarda só seu *Sim* "
        "para confirmação! ({payment_text}. Responda PARAR para sair.)"
    )
    stage1_interest_template: str = (
        "{greeting} Vi que você se interessou por {interest} na {brand_name}. "
        "Quer que eu avance com seu atendimento hoje? "
        "({payment_text}. Responda PARAR caso não queira lembretes.)"
    )
    stage2_preview_template: str = (
        "Olá, {greeting_name}! Aqui é da {brand_name}. "
        "Seu interesse em {interest} ficou salvo por aqui ({payment_text}). "
        "Se quiser retomar hoje, responda por aqui! (Para sair, responda PARAR.)"
    )
    recurring_message_template: str = (
        "Boa noite{greeting_name}! Passando para lembrar que a {brand_name} já está atendendo hoje "
        "({payment_text}). Se quiser reservar seu horário, responda por aqui. "
        "(Caso não queira receber lembretes, responda PARAR.)"
    )
    promo_footer: str = "({payment_text}. Para sair, responda PARAR.)"


@dataclass(slots=True)
class GuardrailsConfig:
    meta_window_hours: int = 24
    rate_limit_max_messages_per_minute: int = 6
    rate_limit_min_outbound_interval_seconds: int = 30
    max_proactive_messages_per_24h: int = 2
    max_clarification_turns: int = 4
    redact_sensitive_pii: bool = True
    enforce_cdc_price_check: bool = True


@dataclass(slots=True)
class LLMConfig:
    enabled: bool = False
    model: str = "gpt-4o-mini"
    api_base_url: str = "https://api.openai.com/v1"
    api_key_env_var: str = "ROV_LLM_API_KEY"
    max_recent_messages: int = 4
    summarize_after_messages: int = 6
    max_prompt_tokens_budget: int = 1200
    max_catalog_items_in_prompt: int = 5
    temperature: float = 0.2


@dataclass(slots=True)
class VerticalConfig:
    vertical_id: str
    brand_name: str
    legal_name: str
    city: str
    timezone: str
    address: str
    pickup_instructions: str
    google_maps_url: str
    whatsapp_display_number: str
    tone: ToneOfVoiceConfig
    commercial_rules: CommercialRulesConfig
    catalog: CatalogConfig
    opening_hours: list[DailySchedule]
    vendors: dict[str, VendorContact]
    primary_handoff_vendor_id: str
    escalation_vendor_ids: list[str]
    meta: MetaCloudConfig
    followup: FollowUpConfig
    guardrails: GuardrailsConfig
    llm: LLMConfig
    allowed_governance_approvers: list[str] = field(default_factory=list)
    metadata: dict[str, str] = field(default_factory=dict)

    def get_primary_vendor(self) -> VendorContact:
        return self.vendors[self.primary_handoff_vendor_id]

    def get_escalation_vendors(self) -> list[VendorContact]:
        return [self.vendors[vid] for vid in self.escalation_vendor_ids if vid in self.vendors]
