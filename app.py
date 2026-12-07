"""Entrypoint principal da aplicação Python ROV Core para a vertical Minas Tchê."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from fastapi import FastAPI

from configs.minas_tche import (
    MinasTcheVerticalHandler,
    build_minas_tche_config,
    build_yunes_config,
    create_yunes_adapter,
)
from rov_core.api import create_fastapi_app, should_verify_signatures_from_env
from rov_core.meta_client import (
    LiveMetaWhatsAppClient,
    MetaAPIError,
    MetaConfigurationError,
    MetaWhatsAppClient,
    MockMetaWhatsAppClient,
    validate_meta_message_payload,
)
from rov_core.orchestrator import ROVCoreOrchestrator
from rov_core.phone import normalize_phone
from rov_core.supabase_client import create_storage_from_env


def build_minas_tche_orchestrator(
    *,
    sqlite_path: str | None = None,
    use_live_meta: bool | None = None,
    use_live_yunes: bool | None = None,
) -> ROVCoreOrchestrator:
    config = build_minas_tche_config()
    yunes_cfg = build_yunes_config()
    storage = create_storage_from_env(sqlite_path or "data/minas_tche_rov.db")
    yunes_adapter = create_yunes_adapter(
        catalog=config.catalog,
        yunes_config=yunes_cfg,
        use_live=use_live_yunes,
    )
    handler = MinasTcheVerticalHandler(
        config=config,
        yunes_adapter=yunes_adapter,
        yunes_config=yunes_cfg,
    )

    live_meta = (
        use_live_meta
        if use_live_meta is not None
        else os.getenv("ROV_LIVE_META_CLIENT", "false").lower() in ("1", "true", "yes")
    )
    meta_client: MetaWhatsAppClient = (
        LiveMetaWhatsAppClient(config.meta) if live_meta else MockMetaWhatsAppClient()
    )

    return ROVCoreOrchestrator(
        config=config,
        vertical_handler=handler,
        storage=storage,
        meta_client=meta_client,
    )


def create_app() -> FastAPI:
    orchestrator = build_minas_tche_orchestrator()
    enable_bg = os.getenv("ROV_ENABLE_FOLLOWUP_SCHEDULER", "true").lower() in ("1", "true", "yes")
    return create_fastapi_app(
        orchestrator,
        verify_webhook_signatures=should_verify_signatures_from_env(),
        enable_followup_scheduler_loop=enable_bg,
    )


app = create_app()


def _run_test_handoff(
    *,
    vendor_phone: str,
    customer_phone: str,
    customer_name: str,
    live: bool,
) -> int:
    normalized_vendor = normalize_phone(vendor_phone)

    if live:
        orch = build_minas_tche_orchestrator(use_live_meta=True)
        primary_vendor = orch.config.get_primary_vendor()
        primary_vendor.whatsapp_phone = normalized_vendor
        try:
            orch.simulate_inbound_text(
                from_phone=customer_phone,
                customer_name=customer_name,
                text="Quero 1 pizza grande de Calabresa",
            )
            handoff_turn = orch.simulate_inbound_text(
                from_phone=customer_phone,
                customer_name=customer_name,
                text="Quero falar com um atendente humano",
            )
        except MetaConfigurationError as exc:
            print(f"[ERRO DE CONFIGURAÇÃO LIVE META] {exc}", file=sys.stderr)
            return 2
        finally:
            orch.storage.close()

        print(
            json.dumps(
                {
                    "mode": "LIVE_META_CLOUD_API",
                    "vendor_phone": normalized_vendor,
                    "customer_phone": normalize_phone(customer_phone),
                    "action": handoff_turn.action,
                    "handoff_id": handoff_turn.handoff_result.handoff_id
                    if handoff_turn.handoff_result
                    else None,
                    "delivery_errors": handoff_turn.handoff_result.delivery_errors
                    if handoff_turn.handoff_result
                    else [],
                },
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0

    captured_requests: list[dict[str, Any]] = []
    seq_counter = {"val": 0}

    class _LocalMetaHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            body = json.loads(raw.decode("utf-8"))
            validate_meta_message_payload(body)
            captured_requests.append({"path": self.path, "payload": body})
            seq_counter["val"] += 1
            if body.get("status") == "read":
                resp_payload: dict[str, Any] = {"success": True}
            else:
                to_val = body.get("to", "")
                resp_payload = {
                    "messaging_product": "whatsapp",
                    "contacts": [{"input": to_val, "wa_id": to_val}],
                    "messages": [{"id": f"wamid.local.handoff.{seq_counter['val']:04d}"}],
                }
            resp = json.dumps(resp_payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)

    server = ThreadingHTTPServer(("127.0.0.1", 0), _LocalMetaHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "handoff_verify.db")
            config = build_minas_tche_config()
            config.get_primary_vendor().whatsapp_phone = normalized_vendor
            config.meta.phone_number_id = "106540352242922"
            config.meta.access_token = "rov_local_verified_test_token"
            config.meta.graph_api_base_url = f"http://127.0.0.1:{port}"

            yunes_cfg = build_yunes_config()
            storage = create_storage_from_env(db_path)
            yunes_adapter = create_yunes_adapter(
                catalog=config.catalog,
                yunes_config=yunes_cfg,
                use_live=False,
            )
            handler = MinasTcheVerticalHandler(
                config=config,
                yunes_adapter=yunes_adapter,
                yunes_config=yunes_cfg,
            )
            live_client = LiveMetaWhatsAppClient(config.meta, backoff_base_seconds=0.0)
            orch = ROVCoreOrchestrator(
                config=config,
                vertical_handler=handler,
                storage=storage,
                meta_client=live_client,
            )

            try:
                orch.simulate_inbound_text(
                    from_phone=customer_phone,
                    customer_name=customer_name,
                    text="Quero 1 pizza grande de Calabresa",
                )
                scheduled_before = len(orch.storage.list_followup_jobs(customer_phone))
                handoff_turn = orch.simulate_inbound_text(
                    from_phone=customer_phone,
                    customer_name=customer_name,
                    text="Quero falar com um atendente humano por favor",
                )
                paused_turn = orch.simulate_inbound_text(
                    from_phone=customer_phone,
                    customer_name=customer_name,
                    text="Oi, ainda estão aí?",
                )
                lead = orch.storage.get_lead(customer_phone)
                jobs = orch.storage.list_followup_jobs(customer_phone)
                vendor_requests = [
                    r for r in captured_requests if r["payload"].get("to") == normalized_vendor
                ]
                assert handoff_turn.action == "HANDOFF_TRIGGERED"
                assert paused_turn.action == "IGNORED_PAUSED"
                assert lead is not None and lead.human_takeover is True and lead.handoff_realizado is True
                assert scheduled_before == 2 and all(j.status == "CANCELLED" for j in jobs)
                assert any(r["payload"].get("type") == "contacts" for r in vendor_requests)
                assert any(r["payload"].get("type") == "text" for r in vendor_requests)
            finally:
                storage.close()
    except MetaAPIError as exc:
        print(f"[ERRO META API] {exc.code}: {exc}", file=sys.stderr)
        return 1
    finally:
        server.shutdown()
        server.server_close()

    print(
        json.dumps(
            {
                "mode": "LOCAL_HTTP_GRAPH_API_VERIFIED",
                "vendor_phone": normalized_vendor,
                "customer_phone": normalize_phone(customer_phone),
                "human_takeover": True,
                "followups_scheduled_before": scheduled_before,
                "followups_status_after": [j.status for j in jobs],
                "post_handoff_action": paused_turn.action,
                "vendor_wire_payloads": [r["payload"] for r in vendor_requests],
            },
            indent=2,
            ensure_ascii=False,
        )
    )
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="ROV Core — Minas Tchê CLI & Server")
    sub = parser.add_subparsers(dest="command", required=True)

    serve_cmd = sub.add_parser("serve", help="Inicia servidor FastAPI/Uvicorn")
    serve_cmd.add_argument("--host", default="0.0.0.0")
    serve_cmd.add_argument("--port", type=int, default=8000)

    sub.add_parser("followup-tick", help="Executa manualmente uma varredura da régua de follow-up")
    sub.add_parser("metrics", help="Imprime métricas consolidadas do banco SQLite")

    handoff_cmd = sub.add_parser(
        "test-handoff",
        help="Executa validação ponta a ponta do handoff humano (vCard + Resumo Executivo + human_takeover)",
    )
    handoff_cmd.add_argument("--vendor-phone", default="5534997418649")
    handoff_cmd.add_argument("--customer-phone", default="5534999001122")
    handoff_cmd.add_argument("--customer-name", default="Cliente Teste Minas Tchê")
    handoff_cmd.add_argument("--live", action="store_true")

    args = parser.parse_args()
    if args.command == "serve":
        import uvicorn

        uvicorn.run(app, host=args.host, port=args.port)
    elif args.command == "followup-tick":
        orch = build_minas_tche_orchestrator()
        try:
            report = orch.run_followup_tick()
            print(
                f"Follow-up tick: processed={report.processed_count} "
                f"sent={report.sent_count} blocked={report.blocked_count} failed={report.failed_count}"
            )
        finally:
            orch.storage.close()
    elif args.command == "metrics":
        orch = build_minas_tche_orchestrator()
        try:
            print(json.dumps(orch.get_metrics_snapshot(), indent=2, ensure_ascii=False))
        finally:
            orch.storage.close()
    elif args.command == "test-handoff":
        raise SystemExit(
            _run_test_handoff(
                vendor_phone=args.vendor_phone,
                customer_phone=args.customer_phone,
                customer_name=args.customer_name,
                live=args.live,
            )
        )


if __name__ == "__main__":
    main()
