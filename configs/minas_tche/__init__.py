"""Pacote de configuração da vertical Minas Tchê para o ROV Core."""

from configs.minas_tche.brand import (
    BRAND_INFO,
    MINAS_TCHE_COMMERCIAL_RULES,
    MINAS_TCHE_OPENING_HOURS,
    MINAS_TCHE_TONE,
)
from configs.minas_tche.catalog import calculate_half_and_half_price, create_minas_tche_catalog
from configs.minas_tche.contacts import (
    MINAS_TCHE_VENDORS,
    YunesIntegrationConfig,
    build_followup_config,
    build_guardrails_config,
    build_llm_config,
    build_meta_cloud_config,
    build_yunes_config,
)
from configs.minas_tche.vertical import MinasTcheVerticalHandler, build_minas_tche_config
from configs.minas_tche.yunes_adapter import (
    LiveYunesHttpAdapter,
    MockYunesAdapter,
    YunesAdapter,
    YunesAdapterError,
    create_yunes_adapter,
    submit_order_with_retry,
    validate_yunes_order_payload,
)

__all__ = [
    "BRAND_INFO",
    "LiveYunesHttpAdapter",
    "MINAS_TCHE_COMMERCIAL_RULES",
    "MINAS_TCHE_OPENING_HOURS",
    "MINAS_TCHE_TONE",
    "MINAS_TCHE_VENDORS",
    "MinasTcheVerticalHandler",
    "MockYunesAdapter",
    "YunesAdapter",
    "YunesAdapterError",
    "YunesIntegrationConfig",
    "build_followup_config",
    "build_guardrails_config",
    "build_llm_config",
    "build_meta_cloud_config",
    "build_minas_tche_config",
    "build_yunes_config",
    "calculate_half_and_half_price",
    "create_minas_tche_catalog",
    "create_yunes_adapter",
    "submit_order_with_retry",
    "validate_yunes_order_payload",
]
