"""Testes de Handoff Humano: human_takeover=True, vCard oficial + Resumo Executivo e Coexistência."""

from __future__ import annotations

from datetime import timedelta

from tests.conftest import FRIDAY_1900, FRIDAY_2000, create_test_orchestrator


def test_handoff_pauses_bot_sends_vcard_and_structured_executive_summary_to_vendor() -> None:
    orch, meta, _ = create_test_orchestrator()
    customer_phone = "5534999040001"
    vendor_phone = orch.config.get_primary_vendor().whatsapp_phone

    # Cliente levanta objeção (delivery) e demonstra interesse antes de negociar desconto fora da alçada
    orch.simulate_inbound_text(
        from_phone=customer_phone,
        customer_name="Fernanda Silva",
        text="Vocês entregam pizza grande de Picanha na Brasa no Santa Mônica?",
        now=FRIDAY_1900,
    )
    handoff_turn = orch.simulate_inbound_text(
        from_phone=customer_phone,
        customer_name="Fernanda Silva",
        text="Entendi, mas se eu pegar 3 pizzas grandes de Picanha na Brasa vocês dão desconto especial?",
        now=FRIDAY_1900 + timedelta(minutes=2),
    )

    assert handoff_turn.action == "HANDOFF_TRIGGERED"
    assert handoff_turn.coexistence_mode == "HUMAN_HANDOFF"
    assert handoff_turn.funnel_status == "TRANSBORDO_HUMANO"
    assert handoff_turn.handoff_result is not None
    assert handoff_turn.handoff_result.reason == "NEGOTIATION_OUT_OF_SCOPE"

    # 1. human_takeover=True e handoff_realizado=True persistidos no SQLite + follow-ups cancelados
    lead = orch.storage.get_lead(customer_phone)
    assert lead is not None
    assert lead.human_takeover is True
    assert lead.handoff_realizado is True
    assert all(j.status == "CANCELLED" for j in orch.storage.list_followup_jobs(customer_phone))

    # 2. Vendedor (Lucas) recebeu vCard oficial + Resumo Executivo estruturado
    vendor_msgs = meta.get_messages_for(vendor_phone)
    vcard_msgs = [m for m in vendor_msgs if m.kind == "VCARD"]
    summary_msgs = [m for m in vendor_msgs if m.kind == "TEXT"]
    assert len(vcard_msgs) == 1
    assert len(summary_msgs) == 1

    vcard = vcard_msgs[0]
    assert vcard.contacts_payload is not None
    assert vcard.contacts_payload[0]["phones"][0]["wa_id"] == customer_phone
    assert "BEGIN:VCARD" in (vcard.vcard_payload or "")
    assert "Fernanda Silva" in (vcard.vcard_payload or "")

    summary_text = summary_msgs[0].body
    assert "Fernanda Silva" in summary_text
    assert "Produtos/Interesse exato:" in summary_text
    assert "Picanha na Brasa" in summary_text
    assert "Objeções levantadas:" in summary_text
    assert "delivery" in summary_text.lower()
    assert "Urgência:" in summary_text
    assert "Próximo passo sugerido:" in summary_text

    # 3. Mensagens seguintes do cliente ficam em silêncio absoluto (bot pausado)
    customer_sent_before = len(meta.get_messages_for(customer_phone))
    after_handoff = orch.simulate_inbound_text(
        from_phone=customer_phone,
        text="Tem alguém aí?",
        now=FRIDAY_1900 + timedelta(minutes=5),
    )
    assert after_handoff.action == "IGNORED_PAUSED"
    assert len(meta.get_messages_for(customer_phone)) == customer_sent_before


def test_critical_complaint_escalates_to_lucas_and_geison_and_allows_explicit_resume() -> None:
    orch, meta, _ = create_test_orchestrator()
    phone = "5534999040002"

    res = orch.simulate_inbound_text(
        from_phone=phone,
        customer_name="Carlos",
        text="DEMORA ABSURDA! FAZ 1 HORA QUE PEDI E NADA!! ISSO É UM ABSURDO!",
        now=FRIDAY_2000,
    )
    assert res.action == "HANDOFF_TRIGGERED"
    assert res.handoff_result is not None
    assert res.handoff_result.reason == "COMPLAINT"

    # Lucas e Geison recebem vCard + resumo crítico
    lucas_phone = orch.config.vendors["lucas"].whatsapp_phone
    geison_phone = orch.config.vendors["geison"].whatsapp_phone
    assert any(m.kind == "VCARD" for m in meta.get_messages_for(lucas_phone))
    assert any(m.kind == "VCARD" for m in meta.get_messages_for(geison_phone))
    assert any("CRÍTICA" in m.body for m in meta.get_messages_for(geison_phone) if m.kind == "TEXT")

    # Retomada explícita após atendimento humano reativa IA e limpa human_takeover
    orch.resume_conversation(phone, resumed_by="lucas", now=FRIDAY_2000 + timedelta(minutes=20))
    lead = orch.storage.get_lead(phone)
    assert lead is not None
    assert lead.human_takeover is False

    resumed_turn = orch.simulate_inbound_text(
        from_phone=phone,
        text="Obrigado! Agora quero pedir 1 pizza grande de Calabresa para retirar às 21:00",
        now=FRIDAY_2000 + timedelta(minutes=22),
    )
    assert resumed_turn.action == "AI_REPLIED"
    assert "Calabresa" in (resumed_turn.reply_text or "")


def test_closing_criterion_on_rodizio_group_triggers_handoff_with_vcard() -> None:
    orch, meta, _ = create_test_orchestrator()
    phone = "5534999040003"
    res = orch.simulate_inbound_text(
        from_phone=phone,
        customer_name="Patrícia",
        text="Quero fechar reserva de rodízio para aniversário hoje",
        now=FRIDAY_1900,
    )
    assert res.action == "HANDOFF_TRIGGERED"
    assert res.handoff_result is not None
    assert res.handoff_result.reason == "CLOSING_READY"
    assert any(
        m.kind == "VCARD"
        for m in meta.get_messages_for(orch.config.get_primary_vendor().whatsapp_phone)
    )
