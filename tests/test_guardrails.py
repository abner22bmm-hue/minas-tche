"""Testes de Guardrails Determinísticos: LGPD, CDC e Meta Anti-Ban."""

from __future__ import annotations

from datetime import timedelta

from rov_core.guardrails import CDCGuardrail, LGPDGuardrail, MetaAntiBanGuardrail
from rov_core.persistence import LeadRecord, utc_now_iso
from tests.conftest import FRIDAY_1900, create_test_orchestrator


def test_lgpd_opt_out_and_no_false_positive_on_order_notes() -> None:
    orch, meta, _ = create_test_orchestrator()

    # "não quero cebola" NÃO pode disparar opt-out
    order_turn = orch.simulate_inbound_text(
        from_phone="5534999010001",
        customer_name="Ana",
        text="Quero 1 pizza grande de Calabresa, não quero cebola, para retirar às 20:30",
        now=FRIDAY_1900,
    )
    assert order_turn.action == "AI_REPLIED"
    lead = orch.storage.get_lead("5534999010001")
    assert lead is not None
    assert lead.opt_out is False
    assert len(orch.storage.list_followup_jobs("5534999010001")) == 2

    # Comando explícito de opt-out grava opt_out=True, cancela follow-ups e bloqueia envios futuros
    opt_out_turn = orch.simulate_inbound_text(
        from_phone="5534999010001",
        text="PARAR",
        now=FRIDAY_1900 + timedelta(minutes=2),
    )
    assert opt_out_turn.action == "OPT_OUT_CONFIRMED"
    lead_after = orch.storage.get_lead("5534999010001")
    assert lead_after is not None
    assert lead_after.opt_out is True
    assert lead_after.status_funil == "OPT_OUT"

    # Follow-ups pendentes foram cancelados imediatamente
    jobs = orch.storage.list_followup_jobs("5534999010001")
    assert all(j.status == "CANCELLED" for j in jobs)

    # Tentativa futura de campanha ou follow-up é bloqueada pela trava LGPD
    auth = orch.guardrails.authorize_outbound(
        lead=lead_after,
        kind="OUTBOUND_TEMPLATE",
        now=FRIDAY_1900 + timedelta(days=8),
        template_name=orch.config.followup.promo_template_name,
    )
    assert auth.allowed is False
    assert auth.reason_code == "OPT_OUT_BLOCKED"

    # Não confunde "não quero borda", "não quero", "não quero mais" ou "vou sair pra buscar" com opt-out
    assert LGPDGuardrail.is_opt_out_command("não quero borda recheada") is False
    assert LGPDGuardrail.is_opt_out_command("não quero") is False
    assert LGPDGuardrail.is_opt_out_command("não quero mais") is False
    assert LGPDGuardrail.is_opt_out_command("vou sair pra buscar") is False
    assert LGPDGuardrail.is_opt_out_command("não quero mais mensagens") is True
    assert LGPDGuardrail.is_opt_out_command("para de mandar mensagem") is True


def test_lgpd_redacts_sensitive_pii_before_logging_and_blocks_pii_requests() -> None:
    orch, _, _ = create_test_orchestrator()
    phone = "5534999010002"

    # CPF e cartão enviados no chat não podem ser persistidos em texto puro
    res = orch.simulate_inbound_text(
        from_phone=phone,
        text="Meu CPF é 123.456.789-00 e meu cartão 4532 0151 1283 0366 CVV 999",
        now=FRIDAY_1900,
    )
    assert res.action == "LGPD_PII_BLOCKED"
    assert "LGPD" in (res.reply_text or "")

    stored_msgs = orch.storage.get_messages(phone)
    customer_msg = next(m for m in stored_msgs if m.role == "CUSTOMER")
    assert "123.456.789-00" not in customer_msg.text
    assert "4532 0151 1283 0366" not in customer_msg.text
    assert "999" not in customer_msg.text
    assert "[CPF_REMOVIDO_LGPD]" in customer_msg.text

    # Redação com acentos ("é") e CPF sem pontuação
    accent_scan = LGPDGuardrail.scan_and_redact_pii("Meu CPF é 12345678900 e meu CVV é 888")
    assert accent_scan.has_sensitive_data is True
    assert "12345678900" not in accent_scan.redacted_text
    assert "888" not in accent_scan.redacted_text

    # Outbound pedindo CPF/RG/Cartão também é bloqueado deterministicamente
    bad_prompt = LGPDGuardrail.validate_outbound_no_pii_request(
        "Por favor, informe seu CPF e o número do cartão para concluir."
    )
    assert bad_prompt.allowed is False
    assert bad_prompt.reason_code == "LGPD_SENSITIVE_DATA_REQUEST"


def test_cdc_blocks_invented_prices_discounts_delivery_and_pix_from_llm() -> None:
    class RogueLLMProvider:
        def generate(self, **kwargs) -> str:
            return (
                "Temos pizza especial por R$ 19,90 com 30% de desconto! "
                "Entregamos na sua casa grátis e você pode pagar na chave Pix abaixo."
            )

    orch, _, _ = create_test_orchestrator(llm_provider=RogueLLMProvider())
    res = orch.simulate_inbound_text(
        from_phone="5534999010003",
        text="Quais promoções vocês têm hoje?",
        now=FRIDAY_1900,
    )

    # Guardrail determinístico CDC bloqueou a saída alucinada do LLM e substituiu por resposta segura
    assert res.action == "AI_REPLIED"
    assert "19,90" not in (res.reply_text or "")
    assert "30% de desconto" not in (res.reply_text or "")
    assert "retirada no balcão" in (res.reply_text or "").lower()
    assert orch.ai_engine.metrics.guardrail_blocks == 1

    # Valida diretamente o motor CDC contra preços inventados vs preços oficiais
    bad_price = CDCGuardrail.validate_response(
        "A pizza de Calabresa sai por R$ 29,90 hoje!",
        orch.config,
    )
    assert bad_price.allowed is False
    assert bad_price.reason_code == "CDC_COMPLIANCE_VIOLATION"

    # Sem bypass misturando negação benigna com oferta proibida ou usando milhar/"reais"
    bypass_attempt = CDCGuardrail.validate_response(
        "Não temos desconto padrão, mas te dou 30% de desconto especial!",
        orch.config,
    )
    assert bypass_attempt.allowed is False
    assert CDCGuardrail.validate_response("Combo sai por R$ 1.250,00.", orch.config).allowed is False
    assert CDCGuardrail.validate_response("Calabresa por 19,90 reais hoje.", orch.config).allowed is False

    valid_price = CDCGuardrail.validate_response(
        "A Pizza Grande de Calabresa custa R$ 70,00 para retirada no balcão (pagamento na maquininha Stone).",
        orch.config,
    )
    assert valid_price.allowed is True


def test_meta_anti_ban_24h_window_rate_limit_and_unsolicited_blast_protection() -> None:
    orch, _, _ = create_test_orchestrator()

    # Lead sem mensagem inbound ou com > 24h NÃO pode receber texto livre
    lead_expired = LeadRecord(
        phone="5534999010004",
        name="Marcos",
        status_funil="QUALIFICADO",
        ultima_interacao=utc_now_iso(FRIDAY_1900 - timedelta(hours=26)),
        last_inbound_at=utc_now_iso(FRIDAY_1900 - timedelta(hours=26)),
        is_existing_customer=True,
        has_consent=True,
    )
    orch.storage.save_lead(lead_expired)

    free_text_verdict = orch.guardrails.authorize_outbound(
        lead=lead_expired,
        kind="FOLLOWUP_STAGE1",
        now=FRIDAY_1900,
    )
    assert free_text_verdict.allowed is False
    assert free_text_verdict.reason_code == "WINDOW_24H_EXPIRED"

    # Com Template Oficial aprovado da Meta, envio após 24h é autorizado
    template_verdict = orch.guardrails.authorize_outbound(
        lead=lead_expired,
        kind="FOLLOWUP_STAGE2_TEMPLATE",
        now=FRIDAY_1900,
        template_name=orch.config.followup.stage2_template_name,
    )
    assert template_verdict.allowed is True

    # Template não aprovado é bloqueado
    unapproved_tpl = orch.guardrails.authorize_outbound(
        lead=lead_expired,
        kind="FOLLOWUP_STAGE2_TEMPLATE",
        now=FRIDAY_1900,
        template_name="template_pirata_nao_aprovado",
    )
    assert unapproved_tpl.allowed is False
    assert unapproved_tpl.reason_code == "UNAPPROVED_META_TEMPLATE"

    # Disparo em massa não solicitado (sem consentimento / não cliente) bloqueado
    non_customer = LeadRecord(
        phone="5534999010005",
        ultima_interacao=utc_now_iso(FRIDAY_1900),
        is_existing_customer=False,
        has_consent=False,
    )
    orch.storage.save_lead(non_customer)
    blast_block = orch.guardrails.authorize_outbound(
        lead=non_customer,
        kind="OUTBOUND_TEMPLATE",
        now=FRIDAY_1900,
        template_name=orch.config.followup.promo_template_name,
    )
    assert blast_block.allowed is False
    assert blast_block.reason_code == "UNSOLICITED_MASS_BLAST_BLOCKED"

    # Rate limit por usuário: respeita teto de mensagens proativas em 24h e cooldown
    lead_active = LeadRecord(
        phone="5534999010006",
        ultima_interacao=utc_now_iso(FRIDAY_1900),
        last_inbound_at=utc_now_iso(FRIDAY_1900),
        is_existing_customer=True,
        has_consent=True,
    )
    orch.storage.save_lead(lead_active)
    orch.guardrails.record_dispatch(lead_active.phone, "FOLLOWUP_STAGE1", FRIDAY_1900)
    cooldown_hit = orch.guardrails.authorize_outbound(
        lead=lead_active,
        kind="OUTBOUND_TEMPLATE",
        now=FRIDAY_1900 + timedelta(seconds=5),
        template_name=orch.config.followup.promo_template_name,
    )
    assert cooldown_hit.allowed is False
    assert cooldown_hit.reason_code == "RATE_LIMIT_OUTBOUND_COOLDOWN"

    orch.guardrails.record_dispatch(
        lead_active.phone, "OUTBOUND_TEMPLATE", FRIDAY_1900 + timedelta(minutes=5)
    )
    cap_hit = orch.guardrails.authorize_outbound(
        lead=lead_active,
        kind="OUTBOUND_TEMPLATE",
        now=FRIDAY_1900 + timedelta(minutes=10),
        template_name=orch.config.followup.promo_template_name,
    )
    assert cap_hit.allowed is False
    assert cap_hit.reason_code == "RATE_LIMIT_24H_PROACTIVE_CAP"


def test_meta_error_codes_131049_131048_132015_classification_and_followup_pause() -> None:
    assert MetaAntiBanGuardrail.classify_meta_error(131049).pause_followup is True
    assert MetaAntiBanGuardrail.classify_meta_error(131048).pause_followup is True
    assert MetaAntiBanGuardrail.classify_meta_error(132015).block_template is True
    assert MetaAntiBanGuardrail.classify_meta_error(131047).classification == "META_REENGAGEMENT_WINDOW_EXPIRED"

    orch, meta, _ = create_test_orchestrator()
    phone = "5534999010007"
    orch.simulate_inbound_text(
        from_phone=phone,
        customer_name="Diego",
        text="Quero 1 pizza grande de Calabresa",
        now=FRIDAY_1900,
    )
    meta.set_simulated_error(131049)
    report = orch.run_followup_tick(now=FRIDAY_1900 + timedelta(hours=3))
    assert report.failed_count == 1
    assert report.items[0].reason == "META_ECOSYSTEM_MARKETING_LIMIT"

    # Follow-up etapa 2 deve ter sido cancelado por segurança anti-ban após erro 131049
    jobs = orch.storage.list_followup_jobs(phone)
    stage2 = next(j for j in jobs if j.stage == 2)
    assert stage2.status == "CANCELLED"
    assert any(a["category"] == "META_ANTI_BAN" for a in orch.storage.list_alerts("lucas"))


def test_meta_132015_persists_blocked_template_and_status_webhook_131049_pauses_followups() -> None:
    orch, meta, _ = create_test_orchestrator()

    # 1. Erro 132015 no envio da Etapa 2 bloqueia persistentemente o template
    phone_tpl = "5534999010008"
    orch.simulate_inbound_text(
        from_phone=phone_tpl,
        customer_name="Carla",
        text="Quero 1 pizza grande de Portuguesa",
        now=FRIDAY_1900,
    )
    meta.set_simulated_error(132015)
    tpl_report = orch.run_followup_tick(now=FRIDAY_1900 + timedelta(hours=38))
    assert tpl_report.failed_count == 1
    stage2_item = next(it for it in tpl_report.items if it.stage == 2)
    assert stage2_item.reason == "META_TEMPLATE_PAUSED"
    assert orch.storage.is_template_blocked(orch.config.followup.stage2_template_name) is True

    lead_other = LeadRecord(
        phone="5534999010009",
        ultima_interacao=utc_now_iso(FRIDAY_1900 - timedelta(hours=30)),
        last_inbound_at=utc_now_iso(FRIDAY_1900 - timedelta(hours=30)),
        is_existing_customer=True,
        has_consent=True,
    )
    orch.storage.save_lead(lead_other)
    blocked_verdict = orch.guardrails.authorize_outbound(
        lead=lead_other,
        kind="FOLLOWUP_STAGE2_TEMPLATE",
        now=FRIDAY_1900,
        template_name=orch.config.followup.stage2_template_name,
    )
    assert blocked_verdict.allowed is False
    assert blocked_verdict.reason_code == "TEMPLATE_PAUSED_BY_META"

    # 2. Webhook assíncrono MESSAGE_STATUS com código 131049 cancela follow-ups pendentes
    phone_status = "5534999010010"
    orch.simulate_inbound_text(
        from_phone=phone_status,
        customer_name="Renato",
        text="Quero 1 pizza grande de Calabresa",
        now=FRIDAY_1900,
    )
    status_payload = {
        "object": "whatsapp_business_account",
        "entry": [
            {
                "id": orch.config.meta.waba_id,
                "changes": [
                    {
                        "field": "messages",
                        "value": {
                            "messaging_product": "whatsapp",
                            "metadata": {"phone_number_id": orch.config.meta.phone_number_id},
                            "statuses": [
                                {
                                    "id": "wamid.status.err.131049",
                                    "status": "failed",
                                    "timestamp": str(int(FRIDAY_1900.timestamp())),
                                    "recipient_id": phone_status,
                                    "errors": [{"code": 131049, "title": "Meta marketing limit"}],
                                }
                            ],
                        },
                    }
                ],
            }
        ],
    }
    res = orch.process_meta_webhook(status_payload, now=FRIDAY_1900 + timedelta(minutes=1))
    assert res.events[0].action == "STATUS_RECORDED"
    assert all(
        j.status == "CANCELLED" and j.block_reason == "META_ECOSYSTEM_MARKETING_LIMIT"
        for j in orch.storage.list_followup_jobs(phone_status)
    )
