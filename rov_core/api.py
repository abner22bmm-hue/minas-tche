"""Camada HTTP FastAPI para Webhooks Meta, fila de follow-up, consulta de funil e operação."""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import PlainTextResponse

from rov_core.orchestrator import ROVCoreOrchestrator


def create_fastapi_app(
    orchestrator: ROVCoreOrchestrator,
    *,
    verify_webhook_signatures: bool = True,
    enable_followup_scheduler_loop: bool = False,
    followup_poll_seconds: float = 60.0,
) -> FastAPI:
    """Fábrica da aplicação FastAPI desacoplada para qualquer vertical ROV Core."""

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        stop_event = asyncio.Event()
        task: asyncio.Task[None] | None = None

        async def _scheduler_loop() -> None:
            while not stop_event.is_set():
                orchestrator.run_followup_tick()
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=followup_poll_seconds)
                except TimeoutError:
                    continue

        if enable_followup_scheduler_loop:
            task = asyncio.create_task(_scheduler_loop())
        try:
            yield
        finally:
            if task is not None:
                stop_event.set()
                await task

    app = FastAPI(
        title=f"ROV Core API — {orchestrator.config.brand_name}",
        version="2.0.0",
        lifespan=lifespan,
    )
    app.state.orchestrator = orchestrator

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "vertical": orchestrator.config.vertical_id,
            "brand": orchestrator.config.brand_name,
            "coexistence_enabled": orchestrator.config.meta.coexistence_enabled,
        }

    @app.get("/webhook/meta")
    async def meta_webhook_challenge(
        hub_mode: str | None = Query(default=None, alias="hub.mode"),
        hub_verify_token: str | None = Query(default=None, alias="hub.verify_token"),
        hub_challenge: str | None = Query(default=None, alias="hub.challenge"),
    ) -> Response:
        result = orchestrator.verify_webhook_get(
            {
                "hub.mode": hub_mode,
                "hub.verify_token": hub_verify_token,
                "hub.challenge": hub_challenge,
            }
        )
        if result.verified and result.challenge is not None:
            return PlainTextResponse(content=result.challenge, status_code=200)
        return PlainTextResponse(content=result.reason or "Forbidden", status_code=403)

    @app.post("/webhook/meta")
    async def meta_webhook_events(request: Request) -> Response:
        raw_body = await request.body()
        sig_header = request.headers.get("X-Hub-Signature-256")
        result = orchestrator.process_meta_webhook(
            raw_body,
            signature_header=sig_header,
            verify_signature=verify_webhook_signatures,
        )
        if not result.accepted:
            return Response(
                content=f'{{"accepted": false, "error": "{result.error}"}}',
                status_code=result.status_code,
                media_type="application/json",
            )
        return Response(
            content=__import__("json").dumps(
                {
                    "accepted": True,
                    "events": [
                        {
                            "message_id": e.message_id,
                            "customer_phone": e.customer_phone,
                            "action": e.action,
                            "funnel_status": e.funnel_status,
                            "nivel_intencao": e.nivel_intencao,
                        }
                        for e in result.events
                    ],
                }
            ),
            status_code=200,
            media_type="application/json",
        )

    @app.post("/followups/run")
    async def run_followups() -> dict[str, Any]:
        report = orchestrator.run_followup_tick()
        return {
            "processed_count": report.processed_count,
            "sent_count": report.sent_count,
            "blocked_count": report.blocked_count,
            "failed_count": report.failed_count,
            "items": [asdict(item) for item in report.items],
        }

    @app.post("/conversations/{phone}/resume")
    async def resume_conversation(phone: str, resumed_by: str = "operator") -> dict[str, Any]:
        return orchestrator.resume_conversation(phone, resumed_by=resumed_by)

    @app.get("/leads")
    async def list_leads() -> dict[str, Any]:
        leads = orchestrator.storage.list_leads()
        return {
            "count": len(leads),
            "leads": [asdict(lead) for lead in leads],
        }

    @app.get("/leads/{phone}")
    async def get_lead(phone: str) -> dict[str, Any]:
        lead = orchestrator.storage.get_lead(phone)
        if not lead:
            raise HTTPException(status_code=404, detail="Lead não encontrado")
        return {
            "lead": asdict(lead),
            "funnel_events": [asdict(ev) for ev in orchestrator.storage.get_funnel_events(phone)],
            "followup_jobs": [asdict(j) for j in orchestrator.storage.list_followup_jobs(phone)],
            "handoffs": orchestrator.storage.list_handoff_logs(phone),
        }

    @app.get("/metrics")
    async def metrics() -> dict[str, Any]:
        return orchestrator.get_metrics_snapshot()

    return app


def should_verify_signatures_from_env() -> bool:
    return os.getenv("ROV_VERIFY_META_SIGNATURE", "true").lower() in ("1", "true", "yes")
