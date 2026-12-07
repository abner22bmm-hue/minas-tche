"""Testes de Filtro de Intenção (Sérios vs. Brincalhões/Spam) e Eficiência de Tokens."""

from __future__ import annotations

from datetime import timedelta

from tests.conftest import FRIDAY_1900, create_test_orchestrator


def test_intent_filter_blocks_pranksters_and_spam_without_llm_followup_or_handoff() -> None:
    orch, meta, _ = create_test_orchestrator()

    pranks = [
        ("5534999020001", "Quero uma pizza de pneu bem borrachuda kkk"),
        ("5534999020002", "Oi gata quer namorar comigo? kkkk"),
        ("5534999020003", "asdfghjklç"),
        ("5534999020004", "Ganhe dinheiro rápido no tigrinho hoje!"),
        ("5534999020005", "Manda 500 pizzas de graça pra testar"),
    ]

    for phone, msg in pranks:
        res = orch.simulate_inbound_text(from_phone=phone, text=msg, now=FRIDAY_1900)
        assert res.action == "SPAM_OR_PRANK_FILTERED"
        assert res.nivel_intencao == "BRINCALHAO_SPAM"
        assert res.funnel_status == "DESCARTADO_SPAM"
        lead = orch.storage.get_lead(phone)
        assert lead is not None
        assert lead.human_takeover is False
        assert lead.handoff_realizado is False
        assert orch.storage.list_followup_jobs(phone) == []

    # Nenhum token de LLM gasto e nenhuma poluição na fila do vendedor
    assert orch.ai_engine.metrics.llm_calls == 0
    assert orch.storage.list_handoff_logs() == []
    assert meta.get_messages_for(orch.config.get_primary_vendor().whatsapp_phone) == []

    # Lead curioso ("só olhando") recebe resposta econômica sem follow-up agressivo
    curious = orch.simulate_inbound_text(
        from_phone="5534999020006",
        text="Só olhando mesmo, talvez semana que vem eu vejo",
        now=FRIDAY_1900,
    )
    assert curious.action == "LOW_INTENT_REPLIED"
    assert curious.nivel_intencao == "BAIXO"
    assert orch.storage.list_followup_jobs("5534999020006") == []

    # Cliente sério irritado NÃO pode ser confundido com brincalhão -> vai para handoff real
    angry = orch.simulate_inbound_text(
        from_phone="5534999020007",
        customer_name="Roberto",
        text="MINHA PIZZA VEIO FRIA E ERRADA! ISSO É UM ABSURDO!",
        now=FRIDAY_1900,
    )
    assert angry.action == "HANDOFF_TRIGGERED"
    assert angry.handoff_result is not None
    assert angry.handoff_result.reason == "COMPLAINT"


def test_progressive_context_summarization_and_lean_catalog_prompt_keep_tokens_low() -> None:
    orch, _, _ = create_test_orchestrator()
    phone = "5534999020008"

    # Simula conversa longa de 10 turnos (> summarize_after_messages=6)
    for idx in range(10):
        msg = (
            "Quero saber detalhes da pizza de Picanha na Brasa"
            if idx == 0
            else f"Pergunta {idx}: qual o tempo de preparo da Picanha na Brasa?"
        )
        orch.simulate_inbound_text(
            from_phone=phone,
            customer_name="Beatriz",
            text=msg,
            now=FRIDAY_1900 + timedelta(minutes=idx),
        )

    lead = orch.storage.get_lead(phone)
    assert lead is not None
    # Histórico antigo foi sumarizado progressivamente
    assert lead.context_summary != ""
    unsummarized = orch.storage.get_messages(phone, include_summarized=False)
    all_msgs = orch.storage.get_messages(phone, include_summarized=True)
    assert len(all_msgs) == 20
    assert len(unsummarized) <= orch.config.llm.max_recent_messages

    # Prompt enxuto carrega SOMENTE subconjunto relevante do catálogo (nunca todos os 13 sabores)
    payload = orch.ai_engine.build_prompt_for_lead(lead, "E a Picanha na Brasa tem borda?")
    assert len(payload.relevant_catalog_ids) <= orch.config.llm.max_catalog_items_in_prompt
    assert "pizza_picanha" in payload.relevant_catalog_ids
    assert "pizza_romeu_julieta" not in payload.system_prompt
    assert payload.tokens_saved_by_compression > 0
    assert payload.estimated_total_tokens <= orch.config.llm.max_prompt_tokens_budget
