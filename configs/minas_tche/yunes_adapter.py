"""Adapter isolado para integração com o PDV Yunes (Python puro: Mock + Live HTTP)."""

from __future__ import annotations

import copy
import http.client
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Literal, Protocol

from configs.minas_tche.catalog import calculate_half_and_half_price, create_minas_tche_catalog
from configs.minas_tche.contacts import YunesIntegrationConfig
from rov_core.config import CatalogBeverage, CatalogConfig, CatalogItem, CatalogModifier
from rov_core.persistence import utc_now_iso

YunesOrderStatus = Literal[
    "QUEUED",
    "IN_PREPARATION",
    "READY_FOR_PICKUP",
    "COMPLETED",
    "CANCELED",
]

YunesErrorCode = Literal[
    "YUNES_UNAVAILABLE",
    "YUNES_TIMEOUT",
    "YUNES_RATE_LIMIT",
    "YUNES_VALIDATION_ERROR",
    "YUNES_AUTH_ERROR",
]


class YunesAdapterError(RuntimeError):
    def __init__(
        self,
        code: YunesErrorCode,
        message: str,
        *,
        retryable: bool,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable
        self.details = details or {}


@dataclass(slots=True)
class YunesOrderReceipt:
    yunes_order_id: str
    pickup_code: str
    status: YunesOrderStatus
    estimated_ready_at: str
    idempotent_replay: bool
    accepted_at: str


@dataclass(slots=True)
class YunesOrderStatusResponse:
    yunes_order_id: str
    pickup_code: str
    client_order_id: str
    status: YunesOrderStatus
    pickup_time: str
    total_brl: float
    updated_at: str


@dataclass(slots=True)
class YunesHealthStatus:
    healthy: bool
    latency_ms: int
    queue_depth: int
    checked_at: str
    message: str | None = None


@dataclass(slots=True)
class YunesCatalogSnapshot:
    source: Literal["MOCK_YUNES", "YUNES_LIVE_API"]
    synced_at: str
    catalog: CatalogConfig
    integration_notes: str


@dataclass(slots=True)
class StoredMockYunesOrder:
    payload: dict[str, Any]
    receipt: YunesOrderReceipt
    updated_at: str


class YunesAdapter(Protocol):
    def submit_pickup_order(self, payload: dict[str, Any]) -> YunesOrderReceipt: ...
    def get_order_status(self, yunes_order_id_or_pickup_code: str) -> YunesOrderStatusResponse | None: ...
    def health_check(self) -> YunesHealthStatus: ...
    def get_catalog_snapshot(self) -> YunesCatalogSnapshot: ...


def validate_yunes_order_payload(payload: dict[str, Any], catalog: CatalogConfig) -> None:
    """Validação estrita compartilhada por MockYunesAdapter e LiveYunesHttpAdapter."""
    client_order_id = str(payload.get("client_order_id") or "")
    if len(client_order_id.strip()) < 3:
        raise YunesAdapterError("YUNES_VALIDATION_ERROR", "client_order_id obrigatório.", retryable=False)

    if payload.get("origin") != "WHATSAPP_AI":
        raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Origem inválida.", retryable=False)

    if payload.get("fulfillment_type") != "COUNTER_PICKUP":
        raise YunesAdapterError(
            "YUNES_VALIDATION_ERROR",
            "Minas Tchê opera somente com retirada no balcão (COUNTER_PICKUP).",
            retryable=False,
        )

    if payload.get("payment_method") != "STONE_ON_PICKUP":
        raise YunesAdapterError(
            "YUNES_VALIDATION_ERROR",
            "Pagamento aceito somente na maquininha Stone na retirada (STONE_ON_PICKUP).",
            retryable=False,
        )

    pickup_time = str(payload.get("pickup_time") or "")
    if not re.match(r"^\d{2}:\d{2}$", pickup_time):
        raise YunesAdapterError(
            "YUNES_VALIDATION_ERROR",
            f'Horário de retirada inválido: "{pickup_time}".',
            retryable=False,
        )

    items = payload.get("items") or []
    if not items:
        raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Pedido sem itens.", retryable=False)

    computed_subtotal = 0.0
    for item in items:
        qty = item.get("quantity", 0)
        if not isinstance(qty, int) or qty <= 0 or qty > 50:
            raise YunesAdapterError("YUNES_VALIDATION_ERROR", f"Quantidade inválida: {qty}", retryable=False)

        if item.get("kind") == "PIZZA":
            if item.get("size") != "GRANDE":
                raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Apenas tamanho GRANDE suportado.", retryable=False)
            flavors = item.get("flavors") or []
            if not flavors or len(flavors) > 2:
                raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Pizza exige 1 ou 2 sabores.", retryable=False)
            total_frac = sum(float(f["fraction"]) for f in flavors)
            if abs(total_frac - 1.0) > 0.001:
                raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Soma das frações deve ser 1.0.", retryable=False)

            matched_flavors = []
            for f in flavors:
                found = next((cf for cf in catalog.items if cf.id == f["id"] and cf.available), None)
                if not found:
                    raise YunesAdapterError(
                        "YUNES_VALIDATION_ERROR",
                        f'Sabor indisponível no catálogo Yunes: "{f["name"]}"',
                        retryable=False,
                    )
                matched_flavors.append(found)

            base_price = (
                calculate_half_and_half_price(
                    matched_flavors[0],
                    matched_flavors[1],
                    catalog.half_and_half_pricing_rule,
                )
                if len(matched_flavors) == 2
                else matched_flavors[0].price_brl
            )

            crust = item.get("crust")
            if crust:
                crust_found = next(
                    (m for m in catalog.modifiers if m.kind == "CRUST" and m.id == crust["id"] and m.available),
                    None,
                )
                if not crust_found:
                    raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Borda inexistente.", retryable=False)
                base_price += crust_found.price_brl

            for addon in item.get("addons") or []:
                addon_found = next(
                    (m for m in catalog.modifiers if m.kind == "ADDON" and m.id == addon["id"] and m.available),
                    None,
                )
                if not addon_found:
                    raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Adicional inexistente.", retryable=False)
                base_price += addon_found.price_brl

            expected_total = round(base_price * qty, 2)
            if abs(expected_total - float(item["total_price_brl"])) > 0.05:
                raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Divergência de valor na pizza.", retryable=False)
            computed_subtotal += float(item["total_price_brl"])

        elif item.get("kind") == "BEVERAGE":
            bev = item.get("beverage")
            if not bev:
                raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Bebida não referenciada.", retryable=False)
            bev_found = next((b for b in catalog.beverages if b.id == bev["id"] and b.available), None)
            if not bev_found:
                raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Bebida indisponível.", retryable=False)
            expected_total = round(bev_found.price_brl * qty, 2)
            if abs(expected_total - float(item["total_price_brl"])) > 0.05:
                raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Divergência de valor na bebida.", retryable=False)
            computed_subtotal += float(item["total_price_brl"])

    if abs(computed_subtotal - float(payload["total_brl"])) > 0.05:
        raise YunesAdapterError("YUNES_VALIDATION_ERROR", "Total divergente no payload Yunes.", retryable=False)


class MockYunesAdapter:
    """Implementação em memória do PDV Yunes para desenvolvimento e testes automatizados."""

    def __init__(
        self,
        *,
        catalog: CatalogConfig | None = None,
        store_code: str = "[PREENCHER: YUNES_STORE_CODE]",
    ) -> None:
        self.catalog = catalog or create_minas_tche_catalog()
        self.store_code = store_code
        self._orders_by_id: dict[str, StoredMockYunesOrder] = {}
        self._order_id_by_client_order_id: dict[str, str] = {}
        self._order_id_by_pickup_code: dict[str, str] = {}
        self._failure_mode: Literal["NONE", "UNAVAILABLE", "TIMEOUT", "RATE_LIMIT"] = "NONE"
        self._remaining_failures: int | None = None
        self._order_seq = 0
        self._attempt_count = 0

    def set_failure_simulation(
        self,
        mode: Literal["NONE", "UNAVAILABLE", "TIMEOUT", "RATE_LIMIT"],
        remaining_failures: int | None = None,
    ) -> None:
        self._failure_mode = mode
        self._remaining_failures = remaining_failures

    def clear_failure_simulation(self) -> None:
        self._failure_mode = "NONE"
        self._remaining_failures = None

    def get_attempt_count(self) -> int:
        return self._attempt_count

    def get_submitted_orders(self) -> list[StoredMockYunesOrder]:
        return [
            StoredMockYunesOrder(
                payload=copy.deepcopy(entry.payload),
                receipt=YunesOrderReceipt(
                    yunes_order_id=entry.receipt.yunes_order_id,
                    pickup_code=entry.receipt.pickup_code,
                    status=entry.receipt.status,
                    estimated_ready_at=entry.receipt.estimated_ready_at,
                    idempotent_replay=entry.receipt.idempotent_replay,
                    accepted_at=entry.receipt.accepted_at,
                ),
                updated_at=entry.updated_at,
            )
            for entry in self._orders_by_id.values()
        ]

    def update_order_status(
        self,
        yunes_order_id_or_pickup_code: str,
        status: YunesOrderStatus,
        updated_at: str | None = None,
    ) -> bool:
        order_id = (
            yunes_order_id_or_pickup_code
            if yunes_order_id_or_pickup_code in self._orders_by_id
            else self._order_id_by_pickup_code.get(yunes_order_id_or_pickup_code)
        )
        if not order_id or order_id not in self._orders_by_id:
            return False
        stored = self._orders_by_id[order_id]
        stored.receipt.status = status
        stored.updated_at = updated_at or utc_now_iso()
        return True

    def _maybe_raise_failure(self) -> None:
        if self._failure_mode == "NONE":
            return
        mode = self._failure_mode
        if self._remaining_failures is not None:
            if self._remaining_failures <= 0:
                self._failure_mode = "NONE"
                self._remaining_failures = None
                return
            self._remaining_failures -= 1

        code_map: dict[str, YunesErrorCode] = {
            "UNAVAILABLE": "YUNES_UNAVAILABLE",
            "TIMEOUT": "YUNES_TIMEOUT",
            "RATE_LIMIT": "YUNES_RATE_LIMIT",
        }
        raise YunesAdapterError(
            code_map[mode],
            f"Falha simulada do Yunes ({mode})",
            retryable=True,
            details={"store_code": self.store_code, "mode": mode},
        )

    def _validate_payload(self, payload: dict[str, Any]) -> None:
        validate_yunes_order_payload(payload, self.catalog)

    def submit_pickup_order(self, payload: dict[str, Any]) -> YunesOrderReceipt:
        self._attempt_count += 1
        self._maybe_raise_failure()
        self._validate_payload(payload)

        client_order_id = str(payload["client_order_id"])
        existing_id = self._order_id_by_client_order_id.get(client_order_id)
        if existing_id:
            existing = self._orders_by_id[existing_id]
            return YunesOrderReceipt(
                yunes_order_id=existing.receipt.yunes_order_id,
                pickup_code=existing.receipt.pickup_code,
                status=existing.receipt.status,
                estimated_ready_at=existing.receipt.estimated_ready_at,
                idempotent_replay=True,
                accepted_at=existing.receipt.accepted_at,
            )

        self._order_seq += 1
        yunes_order_id = f"YUN-{self._order_seq:06d}"
        pickup_code = f"MT-{self._order_seq:04d}"
        accepted_at = utc_now_iso()

        receipt = YunesOrderReceipt(
            yunes_order_id=yunes_order_id,
            pickup_code=pickup_code,
            status="QUEUED",
            estimated_ready_at=f"{payload['pickup_date']}T{payload['pickup_time']}:00",
            idempotent_replay=False,
            accepted_at=accepted_at,
        )
        self._orders_by_id[yunes_order_id] = StoredMockYunesOrder(
            payload=copy.deepcopy(payload),
            receipt=receipt,
            updated_at=accepted_at,
        )
        self._order_id_by_client_order_id[client_order_id] = yunes_order_id
        self._order_id_by_pickup_code[pickup_code] = yunes_order_id
        return YunesOrderReceipt(
            yunes_order_id=receipt.yunes_order_id,
            pickup_code=receipt.pickup_code,
            status=receipt.status,
            estimated_ready_at=receipt.estimated_ready_at,
            idempotent_replay=False,
            accepted_at=receipt.accepted_at,
        )

    def get_order_status(self, yunes_order_id_or_pickup_code: str) -> YunesOrderStatusResponse | None:
        self._maybe_raise_failure()
        order_id = (
            yunes_order_id_or_pickup_code
            if yunes_order_id_or_pickup_code in self._orders_by_id
            else self._order_id_by_pickup_code.get(yunes_order_id_or_pickup_code)
        )
        if not order_id or order_id not in self._orders_by_id:
            return None
        stored = self._orders_by_id[order_id]
        return YunesOrderStatusResponse(
            yunes_order_id=stored.receipt.yunes_order_id,
            pickup_code=stored.receipt.pickup_code,
            client_order_id=stored.payload["client_order_id"],
            status=stored.receipt.status,
            pickup_time=stored.payload["pickup_time"],
            total_brl=float(stored.payload["total_brl"]),
            updated_at=stored.updated_at,
        )

    def health_check(self) -> YunesHealthStatus:
        checked_at = utc_now_iso()
        if self._failure_mode != "NONE":
            return YunesHealthStatus(
                healthy=False,
                latency_ms=0,
                queue_depth=len(self._orders_by_id),
                checked_at=checked_at,
                message=f"Simulação de indisponibilidade ativa: {self._failure_mode}",
            )
        return YunesHealthStatus(
            healthy=True,
            latency_ms=12,
            queue_depth=len(self._orders_by_id),
            checked_at=checked_at,
        )

    def get_catalog_snapshot(self) -> YunesCatalogSnapshot:
        return YunesCatalogSnapshot(
            source="MOCK_YUNES",
            synced_at=utc_now_iso(),
            catalog=copy.deepcopy(self.catalog),
            integration_notes="Mock em memória ativo. Defina YUNES_API_BASE_URL e YUNES_API_KEY para ativar LiveYunesHttpAdapter.",
        )


class LiveYunesHttpAdapter:
    """Cliente HTTP de produção para API/Ponte do PDV Yunes via stdlib urllib."""

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        store_code: str,
        catalog: CatalogConfig | None = None,
        timeout_ms: int = 4000,
    ) -> None:
        cleaned_url = (base_url or "").strip().rstrip("/")
        cleaned_key = (api_key or "").strip()
        if not re.match(r"^https?://\S+$", cleaned_url) or "[PREENCHER" in cleaned_url:
            raise YunesAdapterError(
                "YUNES_VALIDATION_ERROR",
                "YUNES_API_BASE_URL inválido ou com placeholder [PREENCHER].",
                retryable=False,
            )
        if not cleaned_key or "[PREENCHER" in cleaned_key:
            raise YunesAdapterError(
                "YUNES_VALIDATION_ERROR",
                "YUNES_API_KEY inválido ou com placeholder [PREENCHER].",
                retryable=False,
            )
        self.base_url = cleaned_url
        self.api_key = cleaned_key
        self.store_code = store_code
        self.catalog = catalog or create_minas_tche_catalog()
        self.timeout_seconds = max(0.2, timeout_ms / 1000.0)

    def _request_json(
        self,
        method: str,
        path: str,
        *,
        payload: dict[str, Any] | None = None,
        extra_headers: dict[str, str] | None = None,
        allow_404: bool = False,
    ) -> dict[str, Any] | None:
        headers: dict[str, str] = {
            "Authorization": f"Bearer {self.api_key}",
            "X-Store-Code": self.store_code,
            "Accept": "application/json",
        }
        if extra_headers:
            headers.update(extra_headers)
        data: bytes | None = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")

        req = urllib.request.Request(
            f"{self.base_url}/{path.lstrip('/')}",
            data=data,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:
                raw = resp.read().decode("utf-8")
                return dict(json.loads(raw)) if raw else {}
        except urllib.error.HTTPError as exc:
            if allow_404 and exc.code == 404:
                return None
            raw_err = exc.read().decode("utf-8", errors="ignore")
            try:
                err_json = json.loads(raw_err) if raw_err else {}
                err_msg = str(err_json.get("message") or err_json.get("error") or raw_err)
            except ValueError:
                err_json = {"raw": raw_err}
                err_msg = raw_err

            if exc.code in (400, 422):
                raise YunesAdapterError(
                    "YUNES_VALIDATION_ERROR",
                    err_msg or f"Erro de validação Yunes (HTTP {exc.code})",
                    retryable=False,
                    details={"http_status": exc.code, "body": err_json},
                ) from exc
            if exc.code in (401, 403):
                raise YunesAdapterError(
                    "YUNES_AUTH_ERROR",
                    err_msg or f"Falha de autenticação Yunes (HTTP {exc.code})",
                    retryable=False,
                    details={"http_status": exc.code, "body": err_json},
                ) from exc
            if exc.code == 429:
                raise YunesAdapterError(
                    "YUNES_RATE_LIMIT",
                    err_msg or "Rate limit Yunes (HTTP 429)",
                    retryable=True,
                    details={"http_status": exc.code, "body": err_json},
                ) from exc
            raise YunesAdapterError(
                "YUNES_UNAVAILABLE",
                err_msg or f"Indisponibilidade Yunes (HTTP {exc.code})",
                retryable=True,
                details={"http_status": exc.code, "body": err_json},
            ) from exc
        except TimeoutError as exc:
            raise YunesAdapterError(
                "YUNES_TIMEOUT",
                f"Timeout na chamada HTTP ao PDV Yunes: {exc}",
                retryable=True,
            ) from exc
        except (urllib.error.URLError, http.client.HTTPException, json.JSONDecodeError) as exc:
            if isinstance(exc, urllib.error.URLError) and isinstance(exc.reason, TimeoutError):
                raise YunesAdapterError(
                    "YUNES_TIMEOUT",
                    f"Timeout na chamada HTTP ao PDV Yunes: {exc.reason}",
                    retryable=True,
                ) from exc
            raise YunesAdapterError(
                "YUNES_UNAVAILABLE",
                f"Falha de conexão HTTP com PDV Yunes: {exc}",
                retryable=True,
            ) from exc

    def submit_pickup_order(self, payload: dict[str, Any]) -> YunesOrderReceipt:
        validate_yunes_order_payload(payload, self.catalog)
        client_order_id = str(payload["client_order_id"])
        data = self._request_json(
            "POST",
            "/v1/orders",
            payload=payload,
            extra_headers={"Idempotency-Key": client_order_id},
        )
        assert data is not None
        return YunesOrderReceipt(
            yunes_order_id=str(data["yunes_order_id"]),
            pickup_code=str(data["pickup_code"]),
            status=data.get("status", "QUEUED"),
            estimated_ready_at=str(
                data.get("estimated_ready_at")
                or f"{payload['pickup_date']}T{payload['pickup_time']}:00"
            ),
            idempotent_replay=bool(data.get("idempotent_replay", False)),
            accepted_at=str(data.get("accepted_at") or utc_now_iso()),
        )

    def get_order_status(self, yunes_order_id_or_pickup_code: str) -> YunesOrderStatusResponse | None:
        encoded = urllib.parse.quote(yunes_order_id_or_pickup_code, safe="")
        data = self._request_json("GET", f"/v1/orders/{encoded}", allow_404=True)
        if data is None:
            return None
        return YunesOrderStatusResponse(
            yunes_order_id=str(data["yunes_order_id"]),
            pickup_code=str(data["pickup_code"]),
            client_order_id=str(data.get("client_order_id") or ""),
            status=data["status"],
            pickup_time=str(data.get("pickup_time") or ""),
            total_brl=float(data.get("total_brl") or 0.0),
            updated_at=str(data.get("updated_at") or utc_now_iso()),
        )

    def health_check(self) -> YunesHealthStatus:
        started = time.perf_counter()
        checked_at = utc_now_iso()
        try:
            data = self._request_json("GET", "/health")
            latency_ms = max(1, int((time.perf_counter() - started) * 1000))
            return YunesHealthStatus(
                healthy=bool((data or {}).get("healthy", True)),
                latency_ms=latency_ms,
                queue_depth=int((data or {}).get("queue_depth", 0)),
                checked_at=checked_at,
                message=(data or {}).get("message"),
            )
        except YunesAdapterError as exc:
            latency_ms = max(1, int((time.perf_counter() - started) * 1000))
            return YunesHealthStatus(
                healthy=False,
                latency_ms=latency_ms,
                queue_depth=0,
                checked_at=checked_at,
                message=f"{exc.code}: {exc}",
            )

    def get_catalog_snapshot(self) -> YunesCatalogSnapshot:
        encoded_store = urllib.parse.quote(self.store_code, safe="")
        data = self._request_json("GET", f"/v1/catalog?store_code={encoded_store}") or {}

        items = [
            CatalogItem(
                id=str(raw["id"]),
                name=str(raw["name"]),
                category=str(raw.get("category") or "TRADICIONAL"),
                price_brl=float(raw["price_brl"]),
                description=str(raw.get("description") or ""),
                aliases=[str(a) for a in (raw.get("aliases") or [raw["name"]])],
                available=bool(raw.get("available", True)),
                media_asset_key=raw.get("media_asset_key"),
            )
            for raw in (data.get("items") or [])
        ] or copy.deepcopy(self.catalog.items)

        modifiers = [
            CatalogModifier(
                id=str(raw["id"]),
                name=str(raw["name"]),
                kind="ADDON" if raw.get("kind") == "ADDON" else "CRUST",
                price_brl=float(raw["price_brl"]),
                aliases=[str(a) for a in (raw.get("aliases") or [raw["name"]])],
                available=bool(raw.get("available", True)),
            )
            for raw in (data.get("modifiers") or [])
        ] or copy.deepcopy(self.catalog.modifiers)

        beverages = [
            CatalogBeverage(
                id=str(raw["id"]),
                name=str(raw["name"]),
                volume_label=str(raw.get("volume_label") or ""),
                price_brl=float(raw["price_brl"]),
                aliases=[str(a) for a in (raw.get("aliases") or [raw["name"]])],
                available=bool(raw.get("available", True)),
                media_asset_key=raw.get("media_asset_key"),
            )
            for raw in (data.get("beverages") or [])
        ] or copy.deepcopy(self.catalog.beverages)

        synced_catalog = CatalogConfig(
            size_label=str(data.get("size_label") or self.catalog.size_label),
            slices_label=str(data.get("slices_label") or self.catalog.slices_label),
            half_and_half_pricing_rule=self.catalog.half_and_half_pricing_rule,
            items=items,
            modifiers=modifiers,
            beverages=beverages,
            media_assets=copy.deepcopy(self.catalog.media_assets),
        )
        return YunesCatalogSnapshot(
            source="YUNES_LIVE_API",
            synced_at=str(data.get("synced_at") or utc_now_iso()),
            catalog=synced_catalog,
            integration_notes=f"Sincronizado via LiveYunesHttpAdapter ({self.base_url}).",
        )


def create_yunes_adapter(
    *,
    catalog: CatalogConfig,
    yunes_config: YunesIntegrationConfig,
    use_live: bool | None = None,
) -> YunesAdapter:
    env_flag = os.getenv("ROV_LIVE_YUNES_ADAPTER")
    has_live_creds = (
        re.match(r"^https?://\S+$", (yunes_config.base_url or "").strip()) is not None
        and "[PREENCHER" not in yunes_config.base_url
        and bool((yunes_config.api_key or "").strip())
        and "[PREENCHER" not in yunes_config.api_key
    )
    should_use_live = (
        use_live
        if use_live is not None
        else (
            env_flag.lower() in ("1", "true", "yes")
            if env_flag is not None
            else has_live_creds
        )
    )
    if should_use_live:
        return LiveYunesHttpAdapter(
            base_url=yunes_config.base_url,
            api_key=yunes_config.api_key,
            store_code=yunes_config.store_code,
            catalog=catalog,
            timeout_ms=yunes_config.timeout_ms,
        )
    return MockYunesAdapter(catalog=catalog, store_code=yunes_config.store_code)


def submit_order_with_retry(
    adapter: YunesAdapter,
    payload: dict[str, Any],
    max_retries: int,
    *,
    backoff_base_seconds: float = 0.0,
) -> tuple[YunesOrderReceipt, int]:
    attempts = 0
    last_error: Exception | None = None
    while attempts <= max_retries:
        attempts += 1
        try:
            receipt = adapter.submit_pickup_order(payload)
            return receipt, attempts
        except YunesAdapterError as exc:
            last_error = exc
            if not exc.retryable or attempts > max_retries:
                raise
            if backoff_base_seconds > 0:
                time.sleep(backoff_base_seconds * (2 ** (attempts - 1)))
    assert last_error is not None
    raise last_error
