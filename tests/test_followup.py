"""Testes do Motor de Reengajamento (Follow-up em 2 Etapas: 24h + 36-48h) e Reuso de Mídia."""

from __future__ import annotations

from datetime import timedelta

from tests.conftest import FRIDAY_1900, create_test_orchestrator


def test_two_stage_followup_24h_view_once_catalog_image_and_36_48h_meta_template() -> None:
    orch, meta, _ = create_test_orchestrator()
    phone = "5534999030001"

    # Lead inicia interesse em Calabresa mas abandona sem informar horário de retirada
    t0 = FRIDAY_1900
    step1 = orch.simulate_inbound_text(
        from_phone=phone,
        customer_name="Mariana",
        text="Oi, quero 1 pizza grande de Calabresa",
        now=t0,
    )
    assert step1.action == "AI_REPLIED"
    assert step1.funnel_status == "AGUARDANDO_HORARIO"

    jobs = orch.storage.list_followup_jobs(phone)
    assert len(jobs) == 2
    assert [j.stage for j in jobs] == [1, 2]

    # Antes do vencimento da Etapa 1 (T + 1h) nada dispara
    early_report = orch.run_followup_tick(now=t0 + timedelta(hours=1))
    assert early_report.sent_count == 0

    # Etapa 1 (T + 2h30 — dentro da janela gratuita de 24h):
    # Envia mensagem contextualizada retomando Calabresa + imagem mapeada do catálogo em visualização única do cache
    stage1_report = orch.run_followup_tick(now=t0 + timedelta(hours=2, minutes=30))
    assert stage1_report.sent_count == 1
    assert stage1_report.items[0].stage == 1
    assert stage1_report.items[0].used_template is False
    assert stage1_report.items[0].used_view_once_catalog_image is True

    lead_after_s1 = orch.storage.get_lead(phone)
    assert lead_after_s1 is not None
    assert lead_after_s1.etapa_followup == 1

    sent_msgs = meta.get_messages_for(phone)
    img_msg = next(m for m in sent_msgs if m.kind == "IMAGE_VIEW_ONCE")
    assert img_msg.media_asset_key == "img_calabresa"
    assert img_msg.view_once is True
    assert img_msg.reused_media_cache is True
    assert img_msg.media_id == "meta_media_pizza_calabresa_01"
    assert img_msg.raw_meta_payload["recipient_type"] == "individual"
    assert "view_once" not in img_msg.raw_meta_payload["image"]
    assert ("id" in img_msg.raw_meta_payload["image"]) ^ (
        "link" in img_msg.raw_meta_payload["image"]
    )
    assert "calabresa" in img_msg.body.lower()
    assert "maquininha stone" in img_msg.body.lower()

    # Cache no SQLite incrementou reutilização sem reupload
    cache_row = orch.storage.get_media_cache("img_calabresa")
    assert cache_row is not None
    assert cache_row["reuse_count"] >= 1

    # Etapa 2 (T + 38h — janela 36h-48h fora da janela de 24h):
    # Usa EXCLUSIVAMENTE Template Oficial aprovado pela Meta
    stage2_report = orch.run_followup_tick(now=t0 + timedelta(hours=38))
    assert stage2_report.sent_count == 1
    assert stage2_report.items[0].stage == 2
    assert stage2_report.items[0].used_template is True

    lead_after_s2 = orch.storage.get_lead(phone)
    assert lead_after_s2 is not None
    assert lead_after_s2.etapa_followup == 2

    tpl_msg = meta.get_messages_for(phone)[-1]
    assert tpl_msg.kind == "TEMPLATE"
    assert tpl_msg.template_name == orch.config.followup.stage2_template_name


def test_followup_blocks_stage1_if_24h_window_expired_and_cancels_when_customer_replies() -> None:
    orch, meta, _ = create_test_orchestrator()
    t0 = FRIDAY_1900

    # Caso 1: Worker atrasou e rodou com 25h (> 24h). Texto livre Etapa 1 DEVE ser bloqueado!
    phone_late = "5534999030002"
    orch.simulate_inbound_text(
        from_phone=phone_late,
        customer_name="Lucas Teste",
        text="Quero 1 pizza grande de Portuguesa",
        now=t0,
    )
    late_report = orch.run_followup_tick(now=t0 + timedelta(hours=25))
    assert late_report.sent_count == 0
    assert late_report.blocked_count == 1
    assert late_report.items[0].status == "BLOCKED"
    assert late_report.items[0].reason == "WINDOW_24H_EXPIRED"

    # Em 38h, Etapa 2 via Template Oficial ainda funciona legalmente
    tpl_report = orch.run_followup_tick(now=t0 + timedelta(hours=38))
    assert tpl_report.sent_count == 1
    assert tpl_report.items[0].used_template is True

    # Caso 2: Cliente responde antes do follow-up -> jobs pendentes anteriores cancelam e pedido fecha sem follow-up
    phone_replied = "5534999030003"
    orch.simulate_inbound_text(
        from_phone=phone_replied,
        text="Quero 1 pizza grande de Calabresa",
        now=t0,
    )
    orch.simulate_inbound_text(
        from_phone=phone_replied,
        text="20:30",
        now=t0 + timedelta(minutes=2),
    )
    confirmed = orch.simulate_inbound_text(
        from_phone=phone_replied,
        text="Sim",
        now=t0 + timedelta(minutes=3),
    )
    assert confirmed.funnel_status == "CONVERTIDO"
    jobs_replied = orch.storage.list_followup_jobs(phone_replied)
    assert all(j.status == "CANCELLED" for j in jobs_replied)

    # Disparo de tick futuro não envia mais nada para cliente convertido
    msg_count_before = len(meta.get_messages_for(phone_replied))
    orch.run_followup_tick(now=t0 + timedelta(hours=3))
    assert len(meta.get_messages_for(phone_replied)) == msg_count_before


def test_catalog_presentation_reuses_mapped_image_in_view_once_mode() -> None:
    orch, meta, _ = create_test_orchestrator()
    phone = "5534999030004"

    res = orch.simulate_inbound_text(
        from_phone=phone,
        text="Pode mandar a foto do cardápio de Picanha?",
        now=FRIDAY_1900,
    )
    assert res.action == "AI_REPLIED"
    assert res.used_catalog_media_view_once is True

    imgs = [m for m in meta.get_messages_for(phone) if m.kind == "IMAGE_VIEW_ONCE"]
    assert len(imgs) == 1
    assert imgs[0].media_asset_key == "img_picanha"
    assert imgs[0].view_once is True
    assert imgs[0].reused_media_cache is True
    assert imgs[0].raw_meta_payload["recipient_type"] == "individual"
    assert "view_once" not in imgs[0].raw_meta_payload["image"]
