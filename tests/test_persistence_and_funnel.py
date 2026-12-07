"""Testes de Persistência SQLite (sobrevivência a restart) e Logger de Funil."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

from tests.conftest import FRIDAY_1900, create_test_orchestrator


def test_sqlite_persists_lead_funnel_state_handoff_and_deduplication_across_restarts(
    tmp_path: Path,
) -> None:
    db_file = str(tmp_path / "minas_tche_persist.db")
    phone = "5534999050001"

    # Instância 1 processa mensagens, faz handoff e grava estado em disco
    orch1, _, _ = create_test_orchestrator(db_path=db_file)
    r1 = orch1.simulate_inbound_text(
        from_phone=phone,
        customer_name="Juliana",
        text="Quero 1 pizza grande de Frango com Catupiry",
        message_id="wamid.persist.001",
        referral_source="ctwa_ad",
        now=FRIDAY_1900,
    )
    assert r1.funnel_status == "AGUARDANDO_HORARIO"

    r2 = orch1.simulate_inbound_text(
        from_phone=phone,
        text="Quero falar com um atendente por favor",
        message_id="wamid.persist.002",
        now=FRIDAY_1900 + timedelta(minutes=1),
    )
    assert r2.action == "HANDOFF_TRIGGERED"
    orch1.storage.close()

    # Instância 2 abre o mesmo arquivo SQLite (simulando restart do servidor Python)
    orch2, meta2, _ = create_test_orchestrator(db_path=db_file)
    try:
        lead = orch2.storage.get_lead(phone)
        assert lead is not None
        assert lead.status_funil == "TRANSBORDO_HUMANO"
        assert lead.nivel_intencao == "ALTO"
        assert lead.handoff_realizado is True
        assert lead.human_takeover is True
        assert lead.opt_out is False
        assert lead.lead_source == "ctwa_ad"
        assert "Frango com Catupiry" in lead.interested_products

        # Replay do mesmo message_id continua ignorado após restart
        dup = orch2.simulate_inbound_text(
            from_phone=phone,
            text="Mensagem duplicada",
            message_id="wamid.persist.001",
            now=FRIDAY_1900 + timedelta(minutes=2),
        )
        assert dup.action == "DUPLICATE_IGNORED"

        # Novo inbound continua pausado após restart porque human_takeover=True persistiu
        silenced = orch2.simulate_inbound_text(
            from_phone=phone,
            text="Oi?",
            message_id="wamid.persist.003",
            now=FRIDAY_1900 + timedelta(minutes=3),
        )
        assert silenced.action == "IGNORED_PAUSED"
        assert meta2.get_messages_for(phone) == []

        # Trilha de funil registrada cronologicamente
        events = orch2.storage.get_funnel_events(phone)
        statuses = [e.to_status for e in events]
        assert "AGUARDANDO_HORARIO" in statuses
        assert "TRANSBORDO_HUMANO" in statuses
    finally:
        orch2.storage.close()
