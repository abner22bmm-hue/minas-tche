"""Testes de integrações HTTP reais (Meta Cloud API, LLM, Supabase PostgREST, Yunes PDV) e Handoff E2E para 5534997418649."""

from __future__ import annotations

import json
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest

from configs.minas_tche import (
    LiveYunesHttpAdapter,
    MinasTcheVerticalHandler,
    MockYunesAdapter,
    build_minas_tche_config,
    build_yunes_config,
    create_yunes_adapter,
    submit_order_with_retry,
)
from rov_core.config import MediaAsset
from rov_core.llm_engine import AIEngine, OpenAICompatibleLLMProvider
from rov_core.meta_client import (
    LiveMetaWhatsAppClient,
    MetaAPIError,
    MetaConfigurationError,
    MetaPayloadValidationError,
    VCardContact,
    build_contacts_payload,
    build_image_payload,
    build_template_payload,
    build_text_payload,
    sanitize_template_param_text,
    validate_meta_message_payload,
)
from rov_core.orchestrator import ROVCoreOrchestrator
from rov_core.persistence import ConversationMessage, LeadRecord, SQLiteStorage, utc_now_iso
from rov_core.supabase_client import SupabaseLeadMirror, SupabaseMirroredStorage
from tests.conftest import FRIDAY_1900, FRIDAY_2000


@contextmanager
def _local_http_server(
    handler_fn: Callable[[str, str, dict[str, str], bytes], tuple[int, dict[str, Any]]],
) -> Iterator[tuple[str, list[dict[str, Any]]]]:
    requests_log: list[dict[str, Any]] = []

    class _Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _handle(self, method: str) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length) if length > 0 else b""
            headers = {k.lower(): v for k, v in self.headers.items()}
            requests_log.append(
                {
                    "method": method,
                    "path": self.path,
                    "headers": headers,
                    "body": raw_body,
                }
            )
            status, resp_obj = handler_fn(method, self.path, headers, raw_body)
            payload_bytes = json.dumps(resp_obj, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload_bytes)))
            self.end_headers()
            self.wfile.write(payload_bytes)

        def do_GET(self) -> None:
            self._handle("GET")

        def do_POST(self) -> None:
            self._handle("POST")

    server = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}", requests_log
    finally:
        server.shutdown()
        server.server_close()


def test_meta_cloud_api_strict_payload_validator_prevents_http_400() -> None:
    # 1. Imagem nunca pode conter view_once ou id+link simultâneos ou caption > 1024
    bad_view_once = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": "5534997418649",
        "type": "image",
        "image": {"id": "media_123", "view_once": True},
    }
    with pytest.raises(MetaPayloadValidationError, match="view_once"):
        validate_meta_message_payload(bad_view_once)

    both_id_and_link = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": "5534997418649",
        "type": "image",
        "image": {"id": "media_123", "link": "https://cdn.minastche.local/a.jpg"},
    }
    with pytest.raises(MetaPayloadValidationError, match="exatamente um"):
        validate_meta_message_payload(both_id_and_link)

    too_long_caption = build_image_payload(
        "5534997418649", media_id="media_123", caption="a" * 1025
    )
    with pytest.raises(MetaPayloadValidationError, match="1024"):
        validate_meta_message_payload(too_long_caption)

    # 2. Texto > 4096 rejeitado
    with pytest.raises(MetaPayloadValidationError, match="4096"):
        validate_meta_message_payload(build_text_payload("5534997418649", "x" * 4097))

    # 3. Parâmetros de template com \n, \t ou 4+ espaços (#132018) são bloqueados, e sanitizador limpa
    bad_tpl = build_template_payload(
        "5534997418649",
        "minas_tche_retomada",
        "pt_BR",
        [{"type": "body", "parameters": [{"type": "text", "text": "Linha 1\nLinha 2"}]}],
    )
    with pytest.raises(MetaPayloadValidationError, match="132018"):
        validate_meta_message_payload(bad_tpl)

    bad_spaces_tpl = build_template_payload(
        "5534997418649",
        "minas_tche_retomada",
        "pt_BR",
        [{"type": "body", "parameters": [{"type": "text", "text": "a    b"}]}],
    )
    with pytest.raises(MetaPayloadValidationError, match="132018"):
        validate_meta_message_payload(bad_spaces_tpl)

    clean_param = sanitize_template_param_text("Pizza\n\tCalabresa     Grande")
    assert clean_param == "Pizza Calabresa Grande"
    validate_meta_message_payload(
        build_template_payload(
            "5534997418649",
            "minas_tche_retomada",
            "pt_BR",
            [{"type": "body", "parameters": [{"type": "text", "text": clean_param}]}],
        )
    )

    # 4. Contato vCard válido
    vcard_payload = build_contacts_payload(
        "5534997418649",
        VCardContact(full_name="Maria Clara", phone="5534999112233", organization="Minas Tchê"),
    )
    validate_meta_message_payload(vcard_payload)

    # Sem last_name / org vazio também é válido segundo schema oficial
    minimal_vcard = build_contacts_payload(
        "5534997418649",
        VCardContact(full_name="Joao", phone="5534999112233", organization=""),
    )
    assert "org" not in minimal_vcard["contacts"][0]
    validate_meta_message_payload(minimal_vcard)


def test_live_meta_whatsapp_client_http_upload_retry_and_expired_media_fallback() -> None:
    # Credenciais placeholder são rejeitadas antes de qualquer tráfego
    placeholder_cfg = build_minas_tche_config().meta
    with pytest.raises(MetaConfigurationError):
        LiveMetaWhatsAppClient(placeholder_cfg).send_text_message("5534997418649", "Oi")

    state = {"msg_calls": 0}

    def _handler(method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, dict[str, Any]]:
        if path.endswith("/media"):
            return 200, {"id": "uploaded_media_999"}
        if path.endswith("/messages"):
            state["msg_calls"] += 1
            body = json.loads(raw.decode("utf-8"))
            # 1ª tentativa retorna 503 (retryable)
            if state["msg_calls"] == 1:
                return 503, {"error": {"code": 2, "message": "Service temporarily unavailable"}}
            # Quando usar media_id expirado -> retorna 400 #100 com detalhes de media ID expirado
            if body.get("type") == "image" and (body.get("image") or {}).get("id") == "expired_id_01":
                return 400, {
                    "error": {
                        "code": 100,
                        "error_subcode": 2388001,
                        "message": "Invalid media ID parameter",
                        "error_data": {"details": "Media id expired or not found"},
                    }
                }
            # Erro 400 não retryable quando destinatário bloqueado simulado
            if body.get("to") == "5534999990400":
                return 400, {
                    "error": {
                        "code": 131049,
                        "error_subcode": 2494010,
                        "message": "Marketing engagement limit",
                        "error_data": {"details": "Ecosystem cap"},
                    }
                }
            return 200, {
                "messaging_product": "whatsapp",
                "contacts": [{"input": body.get("to", ""), "wa_id": body.get("to", "")}],
                "messages": [{"id": f"wamid.http.{state['msg_calls']}"}],
            }
        return 404, {}

    with _local_http_server(_handler) as (base_url, req_log):
        cfg = build_minas_tche_config().meta
        cfg.graph_api_base_url = base_url
        cfg.phone_number_id = "106540352242922"
        cfg.access_token = "live_token_test_123"
        client = LiveMetaWhatsAppClient(cfg, backoff_base_seconds=0.0)

        # 1. Retry em 503 na entrega de texto
        res = client.send_text_message("5534997418649", "Olá via HTTP real")
        assert res["messages"][0]["id"] == "wamid.http.2"
        assert req_log[0]["headers"]["authorization"] == "Bearer live_token_test_123"

        # 2. Upload multipart /media retorna media_id
        media_id = client.upload_media(b"\xff\xd8\xff\xe0jpegbytes", filename="calabresa.jpg", mime_type="image/jpeg")
        assert media_id == "uploaded_media_999"
        upload_req = next(r for r in req_log if r["path"].endswith("/media"))
        assert "multipart/form-data" in upload_req["headers"]["content-type"]
        assert b"calabresa.jpg" in upload_req["body"]

        # 3. Media ID expirado no cache invalida SQLite e faz fallback automático via link HTTP(S) sem view_once no wire
        storage = SQLiteStorage(":memory:")
        asset = MediaAsset(
            asset_key="img_calabresa",
            title="Calabresa",
            image_url="https://cdn.example.com/calabresa.jpg",
            meta_media_id="expired_id_01",
            view_once=True,
        )
        storage.upsert_media_cache(
            asset_key=asset.asset_key,
            image_url=asset.image_url,
            meta_media_id="expired_id_01",
            mime_type=asset.mime_type,
            view_once=True,
            now_iso=utc_now_iso(FRIDAY_1900),
        )
        img_resp = client.send_catalog_image_view_once(
            "5534997418649",
            asset,
            caption="Pizza Grande de Calabresa",
            storage=storage,
            now_iso=utc_now_iso(FRIDAY_1900),
        )
        assert "messages" in img_resp
        cache_after = storage.get_media_cache("img_calabresa")
        assert cache_after is not None
        assert cache_after["meta_media_id"] is None
        last_img_payload = json.loads(req_log[-1]["body"].decode("utf-8"))
        assert last_img_payload["image"]["link"] == "https://cdn.example.com/calabresa.jpg"
        assert "view_once" not in last_img_payload["image"]

        # 4. Erro 400 (#131049) NÃO faz retry e extrai subcode + error_data.details
        calls_before = state["msg_calls"]
        with pytest.raises(MetaAPIError) as exc_info:
            client.send_text_message("5534999990400", "Promo")
        assert exc_info.value.code == 131049
        assert exc_info.value.subcode == 2494010
        assert exc_info.value.details == "Ecosystem cap"
        assert exc_info.value.retryable is False
        assert state["msg_calls"] == calls_before + 1


def test_openai_compatible_llm_provider_http_retry_usage_budget_and_fallback() -> None:
    calls = {"count": 0}

    def _llm_handler(method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, dict[str, Any]]:
        calls["count"] += 1
        if calls["count"] == 1:
            return 429, {"error": {"message": "Rate limit"}}
        if calls["count"] == 2:
            return 200, {
                "choices": [{"message": {"content": "Calabresa Grande custa R$ 70,00 para retirada no balcão."}}],
                "usage": {"prompt_tokens": 120, "completion_tokens": 18, "total_tokens": 138},
            }
        # 3ª chamada: content None (simula tool-call ou resposta vazia -> fallback seguro!)
        return 200, {"choices": [{"message": {"content": None}}]}

    with _local_http_server(_llm_handler) as (base_url, _):
        config = build_minas_tche_config()
        config.llm.enabled = True
        config.llm.max_prompt_tokens_budget = 220
        storage = SQLiteStorage(":memory:")
        from rov_core.guardrails import GuardrailsEngine

        guardrails = GuardrailsEngine(config, storage)
        provider = OpenAICompatibleLLMProvider(
            model="gpt-4o-mini",
            api_base_url=base_url,
            api_key="sk-test-123",
            backoff_base_seconds=0.0,
        )
        engine = AIEngine(config=config, storage=storage, guardrails=guardrails, provider=provider)
        lead = storage.get_or_create_lead("5534999880001", name="Paula", now=FRIDAY_1900)
        lead.context_summary = "Resumo longo anterior sobre preferencias da cliente " * 8
        for i in range(4):
            storage.append_message(
                ConversationMessage(
                    id=f"m-{i}",
                    phone=lead.phone,
                    role="CUSTOMER",
                    text=f"Turno longo {i} " * 15,
                    timestamp=utc_now_iso(FRIDAY_1900 + timedelta(minutes=i)),
                )
            )

        # 1. Retry em 429 + resposta real + métricas usage + orçamento estrito
        reply = engine.generate_safe_reply(lead=lead, user_message="Qual o valor da Calabresa?")
        assert "R$ 70,00" in reply
        assert engine.metrics.provider_prompt_tokens == 120
        assert engine.metrics.provider_completion_tokens == 18
        assert engine.metrics.last_prompt_payload is not None
        assert engine.metrics.last_prompt_payload.estimated_total_tokens <= config.llm.max_prompt_tokens_budget

        # 2. Content None não gera string "None"; dispara DeterministicFallbackProvider e registra telemetria
        fallback_reply = engine.generate_safe_reply(lead=lead, user_message="Tem cardápio?")
        assert "None" not in fallback_reply
        assert engine.metrics.fallback_count == 1
        assert engine.metrics.last_error is not None


def test_supabase_mirrored_storage_persists_locally_even_during_outage(tmp_path: Path) -> None:
    state = {"fail_mode": False, "attempts": 0}

    def _supa_handler(method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any]:
        state["attempts"] += 1
        if state["fail_mode"]:
            return 503, {"message": "Supabase down"}
        if state["attempts"] == 1:
            return 503, {"message": "Transient 503"}
        return 201, [{"ok": True}]

    with _local_http_server(_supa_handler) as (base_url, req_log):
        mirror = SupabaseLeadMirror(
            url=base_url,
            service_role_key="service_role_test_secret",
            max_retries=1,
            backoff_base_seconds=0.0,
        )
        assert mirror.health_check() is True  # retry em 503 recuperou
        db_file = tmp_path / "mirrored.db"
        storage = SupabaseMirroredStorage(db_file, mirror=mirror)

        lead = storage.get_or_create_lead("5534999770001", name="Gustavo", now=FRIDAY_1900)
        assert any("/rest/v1/leads" in r["path"] for r in req_log)
        assert lead.phone == "5534999770001"

        # Queda total do Supabase não derruba persistência local nem webhook
        state["fail_mode"] = True
        lead.name = "Gustavo Editado"
        storage.save_lead(lead)
        assert storage.mirror_errors_count >= 1
        reloaded = storage.get_lead("5534999770001")
        assert reloaded is not None and reloaded.name == "Gustavo Editado"
        storage.close()


def test_live_yunes_http_adapter_submit_status_health_catalog_and_errors() -> None:
    calls = {"submit": 0}
    orders: dict[str, dict[str, Any]] = {}

    def _yunes_handler(method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any]:
        if headers.get("authorization") != "Bearer yunes_secret_key":
            return 401, {"message": "Unauthorized"}
        if method == "GET" and path == "/health":
            return 200, {"healthy": True, "queue_depth": len(orders)}
        if method == "GET" and path.startswith("/v1/catalog"):
            return 200, {
                "size_label": "Grande",
                "slices_label": "8 fatias",
                "items": [
                    {
                        "id": "pizza_calabresa",
                        "name": "Calabresa",
                        "category": "TRADICIONAL",
                        "price_brl": 70.0,
                        "aliases": ["calabresa"],
                        "available": True,
                    }
                ],
            }
        if method == "POST" and path == "/v1/orders":
            calls["submit"] += 1
            if calls["submit"] == 1:
                return 503, {"message": "PDV ocupado"}
            payload = json.loads(raw.decode("utf-8"))
            cid = payload["client_order_id"]
            if cid in orders:
                return 200, {**orders[cid], "idempotent_replay": True}
            receipt = {
                "yunes_order_id": "YUN-LIVE-001",
                "pickup_code": "MT-7777",
                "status": "QUEUED",
                "estimated_ready_at": f"{payload['pickup_date']}T{payload['pickup_time']}:00",
                "accepted_at": utc_now_iso(FRIDAY_1900),
            }
            orders[cid] = receipt
            orders["MT-7777"] = {
                **receipt,
                "client_order_id": cid,
                "pickup_time": payload["pickup_time"],
                "total_brl": payload["total_brl"],
                "updated_at": utc_now_iso(FRIDAY_1900),
            }
            return 201, receipt
        if method == "GET" and path.startswith("/v1/orders/"):
            code = path.rsplit("/", 1)[-1]
            if code in orders:
                return 200, orders[code]
            return 404, {"message": "Not found"}
        return 404, {}

    with _local_http_server(_yunes_handler) as (base_url, req_log):
        cfg = build_minas_tche_config()
        y_cfg = build_yunes_config()
        y_cfg.base_url = base_url
        y_cfg.api_key = "yunes_secret_key"
        y_cfg.store_code = "MT_UBERLANDIA_01"

        adapter = create_yunes_adapter(catalog=cfg.catalog, yunes_config=y_cfg)
        assert isinstance(adapter, LiveYunesHttpAdapter)

        health = adapter.health_check()
        assert health.healthy is True
        cat_snap = adapter.get_catalog_snapshot()
        assert cat_snap.source == "YUNES_LIVE_API"
        assert cat_snap.catalog.items[0].name == "Calabresa"

        payload = {
            "client_order_id": "cli-order-001",
            "store_code": y_cfg.store_code,
            "origin": "WHATSAPP_AI",
            "fulfillment_type": "COUNTER_PICKUP",
            "payment_method": "STONE_ON_PICKUP",
            "pickup_date": "2026-12-04",
            "pickup_time": "20:30",
            "items": [
                {
                    "kind": "PIZZA",
                    "size": "GRANDE",
                    "quantity": 1,
                    "flavors": [{"id": "pizza_calabresa", "name": "Calabresa", "fraction": 1.0}],
                    "addons": [],
                    "total_price_brl": 70.0,
                }
            ],
            "total_brl": 70.0,
        }
        receipt, attempts = submit_order_with_retry(adapter, payload, max_retries=2)
        assert attempts == 2
        assert receipt.pickup_code == "MT-7777"
        post_req = next(r for r in req_log if r["path"] == "/v1/orders")
        assert post_req["headers"]["idempotency-key"] == "cli-order-001"
        assert post_req["headers"]["x-store-code"] == "MT_UBERLANDIA_01"

        status = adapter.get_order_status("MT-7777")
        assert status is not None and status.total_brl == 70.0
        assert adapter.get_order_status("MT-0000") is None

        # Credencial inválida em create_yunes_adapter fallback para Mock quando placeholder
        y_mock_cfg = build_yunes_config()
        assert isinstance(create_yunes_adapter(catalog=cfg.catalog, yunes_config=y_mock_cfg), MockYunesAdapter)


def test_coexistence_echo_pause_blocks_followup_and_auto_resumes_in_utc() -> None:
    from tests.conftest import create_test_orchestrator

    orch, meta, _ = create_test_orchestrator()
    phone = "5534999660001"

    orch.simulate_inbound_text(
        from_phone=phone,
        customer_name="Thiago",
        text="Quero 1 pizza grande de Calabresa",
        now=FRIDAY_1900,
    )
    orch.simulate_human_business_app_echo(
        to_customer_phone=phone,
        text="Aqui é o Lucas, te respondo já!",
        now=FRIDAY_1900 + timedelta(minutes=1),
    )

    # Enquanto em HUMAN_ECHO_PAUSED, follow-up e resposta da IA ficam bloqueados
    msg_before = len(meta.get_messages_for(phone))
    ignored = orch.simulate_inbound_text(
        from_phone=phone,
        text="Ok, aguardo",
        now=FRIDAY_1900 + timedelta(minutes=10),
    )
    assert ignored.action == "IGNORED_PAUSED"
    assert ignored.coexistence_mode == "HUMAN_ECHO_PAUSED"

    lead = orch.storage.get_lead(phone)
    assert lead is not None
    verdict = orch.guardrails.authorize_outbound(
        lead=lead,
        kind="FOLLOWUP_STAGE1",
        now=FRIDAY_1900 + timedelta(minutes=15),
    )
    assert verdict.allowed is False
    assert verdict.reason_code == "HUMAN_ECHO_PAUSED"
    assert len(meta.get_messages_for(phone)) == msg_before

    # Após 45 min (UTC), retoma automaticamente AI_ACTIVE
    resumed = orch.simulate_inbound_text(
        from_phone=phone,
        text="Quero retirar às 20:45",
        now=FRIDAY_1900 + timedelta(minutes=50),
    )
    assert resumed.action == "AI_REPLIED"
    assert resumed.coexistence_mode == "AI_ACTIVE"

    # OutboundCampaignManager trata MetaAPIError 132015 sem levantar exceção não tratada
    orch.storage.save_lead(
        LeadRecord(
            phone="5534998880002",
            name="Bia",
            ultima_interacao=utc_now_iso(FRIDAY_2000 - timedelta(days=10)),
            is_existing_customer=True,
            has_consent=True,
            typical_order_days=[5],
        )
    )
    meta.set_simulated_error(132015)
    camp_report = orch.outbound_campaigns.run_recurring_reminder_campaign(now=FRIDAY_2000)
    assert camp_report.sent_count == 0
    assert any(d.reason == "META_TEMPLATE_PAUSED" for d in camp_report.decisions)
    assert orch.storage.is_template_blocked(orch.config.followup.recurring_template_name)


def test_real_http_handoff_to_test_vendor_5534997418649_and_131047_fallback(tmp_path: Path) -> None:
    cfg = build_minas_tche_config()
    assert cfg.get_primary_vendor().whatsapp_phone == "5534997418649"

    state = {"simulate_vendor_131047": False, "seq": 0}
    captured: list[dict[str, Any]] = []

    def _meta_handler(method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, dict[str, Any]]:
        body = json.loads(raw.decode("utf-8"))
        validate_meta_message_payload(body)
        captured.append(body)
        if (
            state["simulate_vendor_131047"]
            and body.get("to") == "5534997418649"
            and body.get("type") in ("contacts", "text")
        ):
            return 400, {
                "error": {
                    "code": 131047,
                    "message": "Re-engagement message: more than 24 hours have passed since vendor last replied.",
                }
            }
        state["seq"] += 1
        return 200, {
            "messaging_product": "whatsapp",
            "contacts": [{"input": body.get("to", ""), "wa_id": body.get("to", "")}],
            "messages": [{"id": f"wamid.real.handoff.{state['seq']:04d}"}],
        }

    with _local_http_server(_meta_handler) as (base_url, _):
        cfg.meta.graph_api_base_url = base_url
        cfg.meta.phone_number_id = "106540352242922"
        cfg.meta.access_token = "live_test_handoff_token"
        cfg.followup.approved_templates.append(cfg.meta.handoff_alert_template_name)

        storage = SQLiteStorage(tmp_path / "handoff_e2e.db")
        yunes = MockYunesAdapter(catalog=cfg.catalog, store_code="MT_TEST")
        handler = MinasTcheVerticalHandler(config=cfg, yunes_adapter=yunes)
        live_meta = LiveMetaWhatsAppClient(cfg.meta, backoff_base_seconds=0.0)
        orch = ROVCoreOrchestrator(
            config=cfg,
            vertical_handler=handler,
            storage=storage,
            meta_client=live_meta,
        )

        try:
            cust_phone = "5534999112233"
            t1 = orch.simulate_inbound_text(
                from_phone=cust_phone,
                customer_name="Cliente Real Teste",
                text="Quero 1 pizza grande de Picanha na Brasa",
                now=FRIDAY_1900,
            )
            assert t1.action == "AI_REPLIED"
            assert len(orch.storage.list_followup_jobs(cust_phone)) == 2

            # Disparo real de handoff para vendedor 5534997418649
            h1 = orch.simulate_inbound_text(
                from_phone=cust_phone,
                customer_name="Cliente Real Teste",
                text="Quero falar com um atendente humano por favor",
                now=FRIDAY_1900 + timedelta(minutes=2),
            )
            assert h1.action == "HANDOFF_TRIGGERED"
            assert h1.handoff_result is not None
            assert h1.handoff_result.vcard_sent_to == ["5534997418649"]
            assert h1.handoff_result.summary_sent_to == ["5534997418649"]
            assert h1.handoff_result.delivery_errors == []

            lead = orch.storage.get_lead(cust_phone)
            assert lead is not None
            assert lead.human_takeover is True
            assert lead.handoff_realizado is True
            assert all(j.status == "CANCELLED" for j in orch.storage.list_followup_jobs(cust_phone))

            # Verifica payloads HTTP reais enviados para 5534997418649
            vendor_wires = [p for p in captured if p.get("to") == "5534997418649"]
            assert [p["type"] for p in vendor_wires] == ["contacts", "text"]
            assert vendor_wires[0]["contacts"][0]["phones"][0]["wa_id"] == cust_phone
            assert "Cliente Real Teste" in vendor_wires[1]["text"]["body"]
            assert "Picanha na Brasa" in vendor_wires[1]["text"]["body"]

            # Após handoff, nova mensagem do cliente fica silenciada sem disparar HTTP
            captured_count_before = len(captured)
            silenced = orch.simulate_inbound_text(
                from_phone=cust_phone,
                text="Tem alguém aí?",
                now=FRIDAY_1900 + timedelta(minutes=4),
            )
            assert silenced.action == "IGNORED_PAUSED"
            # Apenas mark_message_as_read ocorreu (nenhuma mensagem text/image outbound)
            assert all(
                p.get("status") == "read" for p in captured[captured_count_before:]
            )

            # Cenário 2: vendedor 5534997418649 com janela 24h fechada (131047) ativa fallback automático via Template Oficial
            state["simulate_vendor_131047"] = True
            cust2 = "5534999112244"
            h2 = orch.simulate_inbound_text(
                from_phone=cust2,
                customer_name="Marcos Vinícius",
                text="Quero falar com o gerente urgente",
                now=FRIDAY_2000,
            )
            assert h2.action == "HANDOFF_TRIGGERED"
            assert h2.handoff_result is not None
            assert "5534997418649" in h2.handoff_result.fallback_templates_sent_to
            tpl_wires = [
                p
                for p in captured
                if p.get("to") == "5534997418649" and p.get("type") == "template"
            ]
            assert len(tpl_wires) == 1
            assert tpl_wires[0]["template"]["name"] == cfg.meta.handoff_alert_template_name
        finally:
            storage.close()
