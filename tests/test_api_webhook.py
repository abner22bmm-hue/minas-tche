"""Testes da camada HTTP FastAPI (webhooks Meta, /followups/run, /leads e /metrics)."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import unittest
from datetime import timedelta

from rov_core.meta_client import sign_webhook_payload
from tests.conftest import FRIDAY_1900, create_test_orchestrator

HAS_FASTAPI = importlib.util.find_spec("fastapi") is not None


async def _call_asgi(
    app,
    method: str,
    path: str,
    *,
    query_string: bytes = b"",
    headers: list[tuple[bytes, bytes]] | None = None,
    body: bytes = b"",
) -> tuple[int, bytes]:
    status_code = 500
    chunks: list[bytes] = []

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": query_string,
        "headers": headers or [],
        "client": ("127.0.0.1", 12345),
        "server": ("testserver", 80),
    }

    sent_body = False

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        nonlocal status_code
        if message["type"] == "http.response.start":
            status_code = int(message["status"])
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    await app(scope, receive, send)
    return status_code, b"".join(chunks)


class TestFastAPIWebhookEndpoints(unittest.TestCase):
    @unittest.skipUnless(HAS_FASTAPI, "FastAPI instalado apenas no runtime pyenv python3")
    def test_fastapi_meta_webhook_challenge_signature_and_funnel_endpoints(self) -> None:
        from rov_core.api import create_fastapi_app

        orch, _, _ = create_test_orchestrator()
        app = create_fastapi_app(
            orch, verify_webhook_signatures=True, enable_followup_scheduler_loop=False
        )

        # 1. GET /health
        st, body = asyncio.run(_call_asgi(app, "GET", "/health"))
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["vertical"], "minas_tche")

        # 2. GET /webhook/meta challenge
        token = orch.config.meta.webhook_verify_token
        st, body = asyncio.run(
            _call_asgi(
                app,
                "GET",
                "/webhook/meta",
                query_string=f"hub.mode=subscribe&hub.verify_token={token}&hub.challenge=ok_123".encode(),
            )
        )
        self.assertEqual(st, 200)
        self.assertEqual(body, b"ok_123")

        # 3. POST /webhook/meta com assinatura válida e inválida
        payload_bytes = json.dumps(
            {
                "object": "whatsapp_business_account",
                "entry": [
                    {
                        "id": orch.config.meta.waba_id,
                        "changes": [
                            {
                                "field": "messages",
                                "value": {
                                    "messaging_product": "whatsapp",
                                    "metadata": {
                                        "display_phone_number": "+5534999999999",
                                        "phone_number_id": orch.config.meta.phone_number_id,
                                    },
                                    "contacts": [{"wa_id": "5534999888777", "profile": {"name": "Joao"}}],
                                    "messages": [
                                        {
                                            "from": "5534999888777",
                                            "id": "wamid.fastapi.001",
                                            "timestamp": str(int((FRIDAY_1900 + timedelta(minutes=1)).timestamp())),
                                            "type": "text",
                                            "text": {"body": "Quero 1 pizza grande de Calabresa"},
                                        }
                                    ],
                                },
                            }
                        ],
                    }
                ],
            }
        ).encode("utf-8")

        bad_st, _ = asyncio.run(
            _call_asgi(
                app,
                "POST",
                "/webhook/meta",
                headers=[(b"x-hub-signature-256", b"sha256=bad")],
                body=payload_bytes,
            )
        )
        self.assertEqual(bad_st, 401)

        sig = sign_webhook_payload(payload_bytes, orch.config.meta.app_secret).encode("utf-8")
        ok_st, ok_body = asyncio.run(
            _call_asgi(
                app,
                "POST",
                "/webhook/meta",
                headers=[(b"x-hub-signature-256", sig)],
                body=payload_bytes,
            )
        )
        self.assertEqual(ok_st, 200)
        parsed = json.loads(ok_body)
        self.assertEqual(parsed["events"][0]["action"], "AI_REPLIED")
        self.assertEqual(parsed["events"][0]["funnel_status"], "AGUARDANDO_HORARIO")

        # 4. GET /leads/5534999888777 e GET /metrics
        lead_st, lead_body = asyncio.run(_call_asgi(app, "GET", "/leads/5534999888777"))
        self.assertEqual(lead_st, 200)
        lead_data = json.loads(lead_body)
        self.assertEqual(lead_data["lead"]["status_funil"], "AGUARDANDO_HORARIO")
        self.assertEqual(len(lead_data["followup_jobs"]), 2)

        met_st, met_body = asyncio.run(_call_asgi(app, "GET", "/metrics"))
        self.assertEqual(met_st, 200)
        self.assertEqual(json.loads(met_body)["total_customer_conversations"], 1)
