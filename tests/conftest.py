"""Helpers compartilhados para suíte de testes ROV Core + Minas Tchê."""

from __future__ import annotations

from datetime import UTC, datetime

from configs.minas_tche import (
    MinasTcheVerticalHandler,
    MockYunesAdapter,
    build_minas_tche_config,
    build_yunes_config,
)
from rov_core.llm_engine import LLMProvider
from rov_core.meta_client import MockMetaWhatsAppClient
from rov_core.orchestrator import ROVCoreOrchestrator
from rov_core.persistence import SQLiteStorage

# Sexta-feira 19:00 BRT (22:00 UTC) e 19:30 BRT (22:30 UTC)
FRIDAY_1900 = datetime(2026, 12, 4, 22, 0, 0, tzinfo=UTC)
FRIDAY_1930 = datetime(2026, 12, 4, 22, 30, 0, tzinfo=UTC)
FRIDAY_2000 = datetime(2026, 12, 4, 23, 0, 0, tzinfo=UTC)
MONDAY_1930 = datetime(2026, 12, 7, 22, 30, 0, tzinfo=UTC)


def create_test_orchestrator(
    *,
    db_path: str = ":memory:",
    llm_provider: LLMProvider | None = None,
) -> tuple[ROVCoreOrchestrator, MockMetaWhatsAppClient, MockYunesAdapter]:
    config = build_minas_tche_config()
    yunes_cfg = build_yunes_config()
    storage = SQLiteStorage(db_path)
    meta_client = MockMetaWhatsAppClient()
    yunes_adapter = MockYunesAdapter(catalog=config.catalog, store_code=yunes_cfg.store_code)
    handler = MinasTcheVerticalHandler(
        config=config,
        yunes_adapter=yunes_adapter,
        yunes_config=yunes_cfg,
    )
    orch = ROVCoreOrchestrator(
        config=config,
        vertical_handler=handler,
        storage=storage,
        meta_client=meta_client,
        llm_provider=llm_provider,
    )
    return orch, meta_client, yunes_adapter
