"""Configuração de marca, tom de voz, horários e regras comerciais da Minas Tchê (Uberlândia - MG)."""

from __future__ import annotations

from rov_core.config import CommercialRulesConfig, DailySchedule, ToneOfVoiceConfig

BRAND_INFO: dict[str, str] = {
    "vertical_id": "minas_tche",
    "brand_name": "Minas Tchê",
    "legal_name": "[PREENCHER: Razão Social / CNPJ Minas Tchê]",
    "city": "Uberlândia - MG",
    "timezone": "America/Sao_Paulo",
    "address": "[PREENCHER: Endereço completo do Minas Tchê em Uberlândia - MG, número e bairro]",
    "pickup_instructions": "[PREENCHER: Instruções de retirada no balcão, ex: informar código do pedido no caixa]",
    "google_maps_url": "[PREENCHER: URL Google Maps Minas Tchê Uberlândia]",
    "whatsapp_display_number": "[PREENCHER: +5534999999999]",
}

MINAS_TCHE_TONE = ToneOfVoiceConfig(
    persona_name="Atendimento Minas Tchê",
    brand_voice_summary="Cordial, acolhedor, objetivo e transparente no jeito mineiro-gaúcho de Uberlândia; zero pressão manipuladora.",
    greeting_template=(
        "Olá{name_suffix}! Bem-vindo(a) ao atendimento do *Minas Tchê* (Uberlândia - MG).\n"
        "Por aqui fazemos pedidos de *pizza grande para retirada no balcão* (pagamento na maquininha Stone na retirada).\n\n"
        "Quer ver o *cardápio* ou já me mandar os sabores e o horário de retirada?"
    ),
    low_intent_reply=(
        "Sem problemas! Por aqui atendemos pedidos de *pizza grande para retirada no balcão* "
        "aqui na Minas Tchê. Quando quiser montar o seu pedido, é só chamar!"
    ),
    forbidden_terms=["delivery grátis", "chave pix", "desconto garantido"],
    max_reply_chars=1200,
)

MINAS_TCHE_COMMERCIAL_RULES = CommercialRulesConfig(
    fulfillment_mode="PICKUP_ONLY",
    payment_mode="STONE_ON_PICKUP",
    accepted_payment_methods_text="[PREENCHER: Débito, Crédito e Vale-Refeição aceitos na maquininha Stone no balcão]",
    allow_unauthorized_discounts=False,
    allow_delivery_promises=False,
    allow_online_payment_links=False,
    min_prep_lead_minutes=25,
    pickup_slot_interval_minutes=15,
    max_items_per_order=15,
    dine_in_summary=(
        "Nosso rodízio de pizza grande no salão tem valor e horários definidos pela casa "
        "([PREENCHER: valor por pessoa e dias do rodízio presencial]). "
        "Pelo WhatsApp fazemos pedidos para retirada no balcão!"
    ),
    forbidden_claims_patterns=[
        r"\bfrete gratis\b",
        r"\bentrega em domicilio\b",
    ],
    extra_rules_summary=[
        "0% delivery (somente retirada no balcão em Uberlândia)",
        "Pagamento presencial exclusivo na maquininha Stone na retirada (nunca Pix/link online)",
        "Apenas Pizza Grande (8 fatias), inteira ou até 2 sabores meio-a-meio",
        "Nunca conceder descontos ou prazos fora das regras da casa",
    ],
)

MINAS_TCHE_OPENING_HOURS: list[DailySchedule] = [
    DailySchedule(0, "Domingo", True, "18:00", "23:30", "23:15"),
    DailySchedule(1, "Segunda-feira", False, "18:00", "23:00", "22:45"),
    DailySchedule(2, "Terça-feira", True, "18:00", "23:30", "23:15"),
    DailySchedule(3, "Quarta-feira", True, "18:00", "23:30", "23:15"),
    DailySchedule(4, "Quinta-feira", True, "18:00", "23:30", "23:15"),
    DailySchedule(5, "Sexta-feira", True, "18:00", "23:45", "23:30"),
    DailySchedule(6, "Sábado", True, "18:00", "23:45", "23:30"),
]
