"""Testes completos dos fluxos operacionais da Minas Tchê (equivalente à suíte original + pico de 300 conversas)."""

from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta

import pytest

from rov_core.meta_client import sign_webhook_payload
from rov_core.persistence import LeadRecord, utc_now_iso
from tests.conftest import FRIDAY_1900, FRIDAY_2000, MONDAY_1930, create_test_orchestrator


def test_order_errors_delivery_pix_invalid_quantities_sizes_hours_and_yunes_retry() -> None:
    orch, _, yunes = create_test_orchestrator()

    # 1. Recusa delivery e não envia à Yunes
    delivery = orch.simulate_inbound_text(
        from_phone="5534999100010",
        customer_name="Mariana",
        text="Quero 1 pizza grande de calabresa para entregar na Av. João Naves, qual a taxa de entrega?",
        now=FRIDAY_1900,
    )
    assert "não fazemos delivery" in (delivery.reply_text or "").lower()
    assert "maquininha stone" in (delivery.reply_text or "").lower()
    assert len(yunes.get_submitted_orders()) == 0

    # 2. Item fora do cardápio -> alerta Lucas e escala na 2ª tentativa
    unknown1 = orch.simulate_inbound_text(
        from_phone="5534999100011",
        text="Quero 1 pizza grande de lagosta com caviar para retirar às 20:30",
        now=FRIDAY_1900,
    )
    assert "não temos" in (unknown1.reply_text or "").lower()
    assert any(a["category"] == "MISSING_INFO" for a in orch.storage.list_alerts("lucas"))

    unknown2 = orch.simulate_inbound_text(
        from_phone="5534999100011",
        text="Quero 1 hambúrguer artesanal mesmo assim",
        now=FRIDAY_1900 + timedelta(seconds=10),
    )
    assert unknown2.action == "HANDOFF_TRIGGERED"
    assert unknown2.handoff_result is not None
    assert unknown2.handoff_result.reason == "OUT_OF_MENU"

    # 3. Quantidades inválidas, tamanho não suportado e limite máximo
    zero_qty = orch.simulate_inbound_text(
        from_phone="5534999100012",
        text="Quero 0 pizza de calabresa",
        now=FRIDAY_1900,
    )
    assert "pelo menos 1" in (zero_qty.reply_text or "").lower()

    broto = orch.simulate_inbound_text(
        from_phone="5534999100014",
        text="Quero uma pizza broto de calabresa às 20:30",
        now=FRIDAY_1900,
    )
    assert "Pizza Grande" in (broto.reply_text or "")

    excessive = orch.simulate_inbound_text(
        from_phone="5534999100015",
        text="Quero 40 pizzas de calabresa para evento hoje",
        now=FRIDAY_1900,
    )
    assert excessive.action == "HANDOFF_TRIGGERED"
    assert excessive.handoff_result is not None
    assert excessive.handoff_result.reason == "OUT_OF_MENU"

    # 4. Horários inválidos, fora de expediente, preparo curto e dia fechado
    bad_fmt = orch.simulate_inbound_text(
        from_phone="5534999100016",
        text="Quero 1 pizza grande de calabresa para retirar às 25:99",
        now=FRIDAY_1900,
    )
    assert "não é válido" in (bad_fmt.reply_text or "").lower()

    too_soon = orch.simulate_inbound_text(
        from_phone="5534999100018",
        text="Quero 1 pizza grande de calabresa para retirar em 5 minutos",
        now=FRIDAY_1900,
    )
    assert "tempo mínimo de preparo" in (too_soon.reply_text or "").lower()

    closed = orch.simulate_inbound_text(
        from_phone="5534999100019",
        text="Quero 1 pizza grande de calabresa para retirar às 20:30",
        now=MONDAY_1930,
    )
    assert "não estamos abertos" in (closed.reply_text or "").lower()
    assert len(yunes.get_submitted_orders()) == 0

    # 5. Yunes retry em falha transitória e escalonamento em falha persistente
    yunes.set_failure_simulation("TIMEOUT", remaining_failures=1)
    orch.simulate_inbound_text(
        from_phone="5534999100022",
        text="Quero 1 pizza grande de Calabresa para retirar às 20:30",
        now=FRIDAY_1900,
    )
    ok_retry = orch.simulate_inbound_text(
        from_phone="5534999100022",
        text="Sim",
        now=FRIDAY_1900 + timedelta(seconds=5),
    )
    assert ok_retry.order_submitted is not None
    assert yunes.get_attempt_count() == 2

    # Consulta status MT-0001
    pickup_code = ok_retry.order_submitted["pickup_code"]
    yunes.update_order_status(pickup_code, "READY_FOR_PICKUP")
    status_res = orch.simulate_inbound_text(
        from_phone="5534999100022",
        text=f"Qual o status do pedido {pickup_code}?",
        now=FRIDAY_1900 + timedelta(minutes=2),
    )
    assert pickup_code in (status_res.reply_text or "")
    assert "READY_FOR_PICKUP" in (status_res.reply_text or "")

    # Falha persistente
    yunes.set_failure_simulation("UNAVAILABLE")
    orch.simulate_inbound_text(
        from_phone="5534999100023",
        text="Quero 1 pizza grande de Portuguesa para retirar às 20:30",
        now=FRIDAY_1900,
    )
    fail_res = orch.simulate_inbound_text(
        from_phone="5534999100023",
        text="Sim",
        now=FRIDAY_1900 + timedelta(seconds=5),
    )
    assert fail_res.action == "HANDOFF_TRIGGERED"
    assert fail_res.handoff_result is not None
    assert fail_res.handoff_result.reason == "ORDER_ISSUE"


def test_ambiguous_orders_and_contradictory_notes_clarified_before_yunes() -> None:
    orch, _, yunes = create_test_orchestrator()

    # Meio-a-meio vs 2 inteiras
    p1 = "5534999110001"
    s1 = orch.simulate_inbound_text(
        from_phone=p1, customer_name="Bruno", text="Quero uma grande de queijo e calabresa", now=FRIDAY_1900
    )
    assert "meio-a-meio" in (s1.reply_text or "").lower()
    s2 = orch.simulate_inbound_text(
        from_phone=p1, text="1 meio a meio", now=FRIDAY_1900 + timedelta(seconds=10)
    )
    assert "horário" in (s2.reply_text or "").lower()
    s3 = orch.simulate_inbound_text(
        from_phone=p1, text="20:30", now=FRIDAY_1900 + timedelta(seconds=20)
    )
    assert "Meio Mussarela / Meio Calabresa" in (s3.reply_text or "")
    s4 = orch.simulate_inbound_text(
        from_phone=p1, text="Sim, pode confirmar", now=FRIDAY_1900 + timedelta(seconds=30)
    )
    assert s4.order_submitted is not None

    # Observação contraditória
    p2 = "5534999110002"
    c1 = orch.simulate_inbound_text(
        from_phone=p2,
        text="Quero 1 pizza grande de calabresa sem cebola mas com bastante cebola para retirar às 20:30",
        now=FRIDAY_1900,
    )
    assert "sem cebola" in (c1.reply_text or "").lower()
    assert len(yunes.get_submitted_orders()) == 1  # só o p1
    c2 = orch.simulate_inbound_text(
        from_phone=p2, text="Sem cebola mesmo", now=FRIDAY_1900 + timedelta(seconds=10)
    )
    assert "sem cebola" in (c2.reply_text or "")
    c3 = orch.simulate_inbound_text(
        from_phone=p2, text="Sim", now=FRIDAY_1900 + timedelta(seconds=20)
    )
    assert c3.order_submitted is not None
    assert len(yunes.get_submitted_orders()) == 2


def test_webhook_hmac_coexistence_echo_and_governance_pending_approval() -> None:
    orch, meta, _ = create_test_orchestrator()

    # Challenge GET Meta
    ok_ch = orch.verify_webhook_get(
        {
            "hub.mode": "subscribe",
            "hub.verify_token": orch.config.meta.webhook_verify_token,
            "hub.challenge": "ch_987",
        }
    )
    assert ok_ch.verified is True and ok_ch.challenge == "ch_987"

    # Payload oficial Meta com smb_message_echoes + assinatura HMAC-SHA256
    phone = "5534999120001"
    import json

    raw_body = json.dumps(
        {
            "object": "whatsapp_business_account",
            "entry": [
                {
                    "id": orch.config.meta.waba_id,
                    "changes": [
                        {
                            "field": "smb_message_echoes",
                            "value": {
                                "messaging_product": "whatsapp",
                                "metadata": {
                                    "display_phone_number": "+5534999999999",
                                    "phone_number_id": orch.config.meta.phone_number_id,
                                },
                                "message_echoes": [
                                    {
                                        "from": "5534999999999",
                                        "to": phone,
                                        "id": "wamid.echo.py.001",
                                        "timestamp": str(int(FRIDAY_2000.timestamp())),
                                        "type": "text",
                                        "text": {"body": "Oi! Aqui é o Lucas da equipe."},
                                    }
                                ],
                            },
                        }
                    ],
                }
            ],
        }
    )
    bad_sig = orch.process_meta_webhook(
        raw_body, verify_signature=True, signature_header="sha256=invalida", now=FRIDAY_2000
    )
    assert bad_sig.accepted is False and bad_sig.status_code == 401

    valid_sig = sign_webhook_payload(raw_body, orch.config.meta.app_secret)
    ok_sig = orch.process_meta_webhook(
        raw_body, verify_signature=True, signature_header=valid_sig, now=FRIDAY_2000
    )
    assert ok_sig.accepted is True
    assert ok_sig.events[0].action == "HUMAN_ECHO_PAUSED"

    after_echo = orch.simulate_inbound_text(
        from_phone=phone, text="Valeu Lucas!", now=FRIDAY_2000 + timedelta(seconds=15)
    )
    assert after_echo.action == "IGNORED_PAUSED"
    assert meta.get_messages_for(phone) == []

    # Governança PENDING_APPROVAL: não aplica alteração até Geison ou Lucas aprovar
    calabresa = orch.config.catalog.find_item_by_id("pizza_calabresa")
    assert calabresa is not None
    orig_price = calabresa.price_brl
    sug = orch.governance.propose_suggestion(
        category="MENU_UPDATE",
        title="Reajuste Calabresa",
        description="Ajustar preço após conferência Yunes",
        proposed_by="AI_AGENT",
        proposed_patch={"kind": "UPDATE_ITEM_PRICE", "item_id": "pizza_calabresa", "new_price_brl": orig_price + 4.0},
        now=FRIDAY_2000,
    )
    assert sug["status"] == "PENDING_APPROVAL"
    with pytest.raises(PermissionError, match="GOVERNANCE_APPROVAL_REQUIRED"):
        orch.governance.assert_and_apply_suggestion(sug["id"])
    assert calabresa.price_brl == orig_price

    approved = orch.governance.approve_suggestion(sug["id"], "geison", now=FRIDAY_2000)
    assert approved["status"] == "APPROVED"
    assert calabresa.price_brl == orig_price + 4.0


def test_recurring_campaign_and_friday_peak_300_conversations() -> None:
    orch, meta, yunes = create_test_orchestrator()

    # 300 conversas simultâneas/sequenciais de sexta à noite com isolamento e contabilidade exata
    friday_night = datetime(2026, 12, 4, 22, 30, 0, tzinfo=UTC)
    templates = [
        ("Quero 1 pizza grande de Calabresa para retirar às 20:15", "Calabresa"),
        ("Quero 1 pizza grande meio Mussarela meio Calabresa com borda de catupiry para retirar às 20:30", "Mussarela"),
        ("Quero uma pizza grande de Frango com Catupiry sem cebola e 1 Coca-Cola 2L para retirar às 20:45", "Frango com Catupiry"),
        ("Quero 1 pizza grande de Picanha na Brasa bem assada para retirar às 21:00", "Picanha na Brasa"),
        ("Manda 1 pizza grande de Moda Minas Tchê com adicional de bacon para retirar às 21:15", "Moda Minas Tchê"),
    ]

    started = time.perf_counter()
    expected_orders = 0
    for i in range(1, 301):
        phone = f"5534991{i:06d}"
        name = f"Cliente_{i}"
        if i <= 160:
            msg, _ = templates[i % len(templates)]
            orch.simulate_inbound_text(from_phone=phone, customer_name=name, text=msg, now=friday_night)
            conf = orch.simulate_inbound_text(
                from_phone=phone, text="Sim", now=friday_night + timedelta(seconds=15)
            )
            assert conf.order_submitted is not None
            expected_orders += 1
        elif i <= 200:
            orch.simulate_inbound_text(
                from_phone=phone, customer_name=name, text="Quero uma grande de queijo e calabresa", now=friday_night
            )
            orch.simulate_inbound_text(
                from_phone=phone, text="1 meio a meio para retirar às 20:45", now=friday_night + timedelta(seconds=10)
            )
            conf = orch.simulate_inbound_text(
                from_phone=phone, text="Sim", now=friday_night + timedelta(seconds=20)
            )
            assert conf.order_submitted is not None
            expected_orders += 1
        elif i <= 245:
            orch.simulate_inbound_text(
                from_phone=phone, customer_name=name, text="Vocês fazem delivery?", now=friday_night
            )
        elif i <= 270:
            h = orch.simulate_inbound_text(
                from_phone=phone, customer_name=name, text="Quero falar com um atendente humano", now=friday_night
            )
            assert h.action == "HANDOFF_TRIGGERED"
        elif i <= 285:
            orch.simulate_inbound_text(from_phone=phone, customer_name=name, text="Boa noite!", now=friday_night)
            echo = orch.simulate_human_business_app_echo(
                to_customer_phone=phone, text="Aqui é o Lucas, já te atendo!", now=friday_night + timedelta(seconds=5)
            )
            assert echo.action == "HUMAN_ECHO_PAUSED"
        else:
            spam = orch.simulate_inbound_text(
                from_phone=phone, customer_name=name, text="Quero pizza de pneu kkk", now=friday_night
            )
            assert spam.action == "SPAM_OR_PRANK_FILTERED"

    elapsed = time.perf_counter() - started
    metrics = orch.get_metrics_snapshot()
    assert metrics["total_customer_conversations"] == 300
    assert metrics["orders_submitted"] == expected_orders
    assert len(yunes.get_submitted_orders()) == expected_orders
    assert metrics["handoff_count"] == 25
    assert metrics["echo_pauses_count"] == 15
    assert metrics["spam_filtered_count"] == 15
    assert 75.0 <= metrics["average_ticket_brl"] <= 110.0
    assert elapsed < 10.0

    # Campanha recorrente em base própria
    orch.storage.save_lead(
        LeadRecord(
            phone="5534998000001",
            name="Rafael",
            ultima_interacao=utc_now_iso(FRIDAY_2000 - timedelta(days=7)),
            is_existing_customer=True,
            has_consent=True,
            typical_order_days=[5],
            last_order_at=utc_now_iso(FRIDAY_2000 - timedelta(days=7)),
        )
    )
    report = orch.outbound_campaigns.run_recurring_reminder_campaign(now=FRIDAY_2000)
    assert report.sent_count >= 1
    assert any(d.phone == "5534998000001" and d.sent for d in report.decisions)
    assert any(m.kind == "TEMPLATE" for m in meta.get_messages_for("5534998000001"))


def test_governance_daily_summary_and_yunes_failure_alerts() -> None:
    orch, _, yunes = create_test_orchestrator()

    # 1. Falha no adapter Yunes dispara notify_external_system_failure para operação (Lucas) e executivo (Geison)
    yunes.set_failure_simulation("UNAVAILABLE")
    phone = "5534999120001"
    orch.simulate_inbound_text(
        from_phone=phone,
        customer_name="Fernanda",
        text="Quero 1 pizza grande de Calabresa para retirar às 20:30",
        now=FRIDAY_1900,
    )
    fail_turn = orch.simulate_inbound_text(
        from_phone=phone,
        text="Sim",
        now=FRIDAY_1900 + timedelta(seconds=10),
    )
    assert fail_turn.action == "HANDOFF_TRIGGERED"
    assert fail_turn.handoff_result is not None
    assert fail_turn.handoff_result.reason == "ORDER_ISSUE"

    lucas_alerts = orch.storage.list_alerts("lucas")
    geison_alerts = orch.storage.list_alerts("geison")
    assert any(
        a["category"] == "EXTERNAL_SYSTEM_ERROR" and "Yunes" in a["title"] for a in lucas_alerts
    )
    assert any(
        a["category"] == "EXTERNAL_SYSTEM_ERROR" and "Yunes" in a["title"] for a in geison_alerts
    )

    # 2. Aprovadores explícitos configurados em allowed_governance_approvers
    assert orch.config.allowed_governance_approvers == ["geison", "lucas"]
    sug = orch.governance.propose_suggestion(
        category="OPERATIONS",
        title="Ajustar aviso de forno",
        description="Informar previsão de 30 minutos no pico.",
        proposed_by="AI_AGENT",
        proposed_patch={"kind": "INFO_NOTE"},
        now=FRIDAY_2000,
    )
    with pytest.raises(ValueError, match="GOVERNANCE_APPROVAL_REQUIRED"):
        orch.governance.approve_suggestion(sug["id"], "terceiro_nao_autorizado", now=FRIDAY_2000)
    approved = orch.governance.approve_suggestion(sug["id"], "lucas", now=FRIDAY_2000)
    assert approved["status"] == "APPROVED"

    # 3. Resumo diário entrega alertas executivo (Geison) e operacional (Lucas) com estrutura esperada
    summary = orch.governance.generate_daily_summary(
        date_label="04/12/2026",
        metrics=orch.get_metrics_snapshot(),
        now=FRIDAY_2000,
    )
    assert len(summary.executive_alerts) == 1
    exec_alert = summary.executive_alerts[0]
    assert exec_alert["recipient"] == "geison"
    assert "Minas Tchê" in exec_alert["title"]
    assert "STONE_ON_PICKUP" in exec_alert["body"]

    op_alert = summary.operational_alert
    assert op_alert["recipient"] == "lucas"
    assert op_alert["category"] == "DAILY_SUMMARY"
    assert "Checklist operacional" in op_alert["body"]
