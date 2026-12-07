"""Canal interno de governança e relatórios executivos/operacionais (agnóstico de vertical)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from rov_core.config import VerticalConfig
from rov_core.persistence import SQLiteStorage, utc_now_iso


@dataclass(slots=True)
class DailySummaryDispatchResult:
    executive_alerts: list[dict[str, Any]]
    operational_alert: dict[str, Any]


class InternalGovernanceManager:
    """Canal interno com tom diferenciado (executivo vs. operacional) e trava PENDING_APPROVAL."""

    def __init__(self, *, config: VerticalConfig, storage: SQLiteStorage) -> None:
        self.config = config
        self.storage = storage
        self.missing_info_count = 0

    def _operational_recipient_id(self) -> str:
        return self.config.primary_handoff_vendor_id

    def _executive_recipient_ids(self) -> list[str]:
        return list(self.config.escalation_vendor_ids) or [self.config.primary_handoff_vendor_id]

    def _allowed_approvers(self) -> set[str]:
        if self.config.allowed_governance_approvers:
            return set(self.config.allowed_governance_approvers)
        return {self._operational_recipient_id(), *self._executive_recipient_ids()}

    def notify_missing_operational_info(
        self,
        *,
        category: str,
        detail: str,
        customer_query: str | None = None,
        suggested_field_marker: str = "[PREENCHER]",
        now: datetime | None = None,
    ) -> dict[str, Any]:
        self.missing_info_count += 1
        recipient = self._operational_recipient_id()
        alert_id = f"alert-{uuid.uuid4().hex[:8]}"
        ts = utc_now_iso(now)
        lines = [
            f"Detalhe: {detail}",
            f'Pergunta/pedido do cliente: "{customer_query}"' if customer_query else None,
            f"Campo pendente: {suggested_field_marker}",
            "Ação recomendada: confirmar dado oficial e aprovar atualização na governança.",
        ]
        body = "\n".join(line for line in lines if line)
        self.storage.add_alert(
            alert_id=alert_id,
            recipient=recipient,
            category="MISSING_INFO",
            severity="WARNING",
            title=f"[Pendência Operacional] Falta informação de {category}",
            body=body,
            metadata={"category": category, "customer_query": customer_query},
            created_at=ts,
        )
        return self.storage.list_alerts(recipient)[-1]

    def notify_external_system_failure(
        self,
        *,
        system_name: str,
        customer_phone: str,
        client_order_id: str,
        error_code: str,
        error_message: str,
        attempts: int,
        now: datetime | None = None,
    ) -> list[dict[str, Any]]:
        ts = utc_now_iso(now)
        op_id = self._operational_recipient_id()
        created: list[dict[str, Any]] = []

        self.storage.add_alert(
            alert_id=f"alert-{uuid.uuid4().hex[:8]}",
            recipient=op_id,
            category="EXTERNAL_SYSTEM_ERROR",
            severity="CRITICAL",
            title=f"[{system_name}] Falha ao registrar pedido {client_order_id}",
            body=(
                f"Erro: {error_code} após {attempts} tentativa(s) — {error_message}\n"
                f"Cliente {customer_phone} recebeu fallback seguro e aguarda atendimento.\n"
                f"Ação: conferir status do sistema {system_name} e lançar manualmente."
            ),
            metadata={"customer_phone": customer_phone, "client_order_id": client_order_id},
            created_at=ts,
        )
        created.append(self.storage.list_alerts(op_id)[-1])

        for exec_id in self._executive_recipient_ids():
            if exec_id == op_id:
                continue
            self.storage.add_alert(
                alert_id=f"alert-{uuid.uuid4().hex[:8]}",
                recipient=exec_id,
                category="EXTERNAL_SYSTEM_ERROR",
                severity="CRITICAL",
                title=f"[Alerta Executivo] Instabilidade no {system_name} impediu registro automático",
                body=(
                    f"Pedido {client_order_id} não entrou automaticamente ({error_code}).\n"
                    f"Operação notificada para lançamento manual sem perda da venda."
                ),
                metadata={"customer_phone": customer_phone, "client_order_id": client_order_id},
                created_at=ts,
            )
            created.append(self.storage.list_alerts(exec_id)[-1])

        return created

    def generate_daily_summary(
        self,
        *,
        date_label: str,
        metrics: dict[str, Any],
        now: datetime | None = None,
    ) -> DailySummaryDispatchResult:
        ts = utc_now_iso(now)
        total_convs = int(metrics.get("total_customer_conversations", 0))
        ai_resolved = int(metrics.get("ai_resolved_conversations", 0))
        resolution_pct = f"{(ai_resolved / total_convs) * 100:.1f}" if total_convs > 0 else "0.0"
        pending_suggestions = len(self.storage.list_suggestions("PENDING_APPROVAL"))
        handoff_reasons = metrics.get("handoffs_by_reason", {})

        exec_alerts: list[dict[str, Any]] = []
        for exec_id in self._executive_recipient_ids():
            self.storage.add_alert(
                alert_id=f"alert-{uuid.uuid4().hex[:8]}",
                recipient=exec_id,
                category="DAILY_SUMMARY",
                severity="INFO",
                title=f"Resumo Executivo {self.config.brand_name} — {date_label}",
                body=(
                    f"Faturamento estimado ({self.config.commercial_rules.payment_mode}): R$ {metrics.get('estimated_revenue_brl', 0.0):.2f} "
                    f"({metrics.get('orders_submitted', 0)} pedidos)\n"
                    f"Ticket médio: R$ {metrics.get('average_ticket_brl', 0.0):.2f}\n"
                    f"Conversas atendidas: {total_convs} | Resolução IA: {resolution_pct}% | Repasses: {metrics.get('handoff_count', 0)}\n"
                    f"Pendências para decisão: {pending_suggestions} sugestão(ões) aguardando aprovação."
                ),
                metadata={"date_label": date_label, "tone": "EXECUTIVE", "metrics": metrics},
                created_at=ts,
            )
            exec_alerts.append(self.storage.list_alerts(exec_id)[-1])

        op_id = self._operational_recipient_id()
        self.storage.add_alert(
            alert_id=f"alert-{uuid.uuid4().hex[:8]}",
            recipient=op_id,
            category="DAILY_SUMMARY",
            severity="INFO",
            title=f"Relatório Operacional do Turno — {date_label}",
            body=(
                f"Fluxo de atendimento: {metrics.get('total_inbound_messages', 0)} mensagens em {total_convs} conversas.\n"
                f"Pedidos registrados: {metrics.get('orders_submitted', 0)}.\n"
                f"Repasses por motivo -> Reclamação: {handoff_reasons.get('COMPLAINT', 0)} | "
                f"Fora do cardápio: {handoff_reasons.get('OUT_OF_MENU', 0)} | "
                f"Problema pedido: {handoff_reasons.get('ORDER_ISSUE', 0)} | "
                f"Pediu humano: {handoff_reasons.get('REQUESTED_HUMAN', 0)}.\n"
                f"Checklist operacional: {self.missing_info_count} pendência(s) [PREENCHER] | "
                f"{pending_suggestions} sugestão(ões) pendente(s)."
            ),
            metadata={"date_label": date_label, "tone": "OPERATIONAL", "metrics": metrics},
            created_at=ts,
        )

        return DailySummaryDispatchResult(
            executive_alerts=exec_alerts,
            operational_alert=self.storage.list_alerts(op_id)[-1],
        )

    def propose_suggestion(
        self,
        *,
        category: str,
        title: str,
        description: str,
        proposed_by: str,
        proposed_patch: dict[str, Any],
        now: datetime | None = None,
    ) -> dict[str, Any]:
        ts = utc_now_iso(now)
        sug_id = f"sug-{uuid.uuid4().hex[:8]}"
        sug = self.storage.create_suggestion(
            {
                "id": sug_id,
                "category": category,
                "title": title,
                "description": description,
                "proposed_by": proposed_by,
                "proposed_patch": proposed_patch,
                "created_at": ts,
            }
        )
        op_id = self._operational_recipient_id()
        self.storage.add_alert(
            alert_id=f"alert-{uuid.uuid4().hex[:8]}",
            recipient=op_id,
            category="GOVERNANCE",
            severity="INFO",
            title=f"[Governança] Nova sugestão aguardando aprovação ({sug_id})",
            body=(
                f"Título: {title}\nCategoria: {category} | Status: PENDING_APPROVAL\n"
                "Nenhuma alteração foi aplicada ainda; depende de aprovação humana explícita."
            ),
            metadata={"suggestion_id": sug_id},
            created_at=ts,
        )
        return sug

    def approve_suggestion(
        self,
        suggestion_id: str,
        approver: str,
        now: datetime | None = None,
    ) -> dict[str, Any]:
        if approver not in self._allowed_approvers():
            raise ValueError(f'GOVERNANCE_APPROVAL_REQUIRED: Aprovador inválido "{approver}".')

        sug = self.storage.get_suggestion(suggestion_id)
        if not sug:
            raise ValueError(f"Sugestão não encontrada: {suggestion_id}")
        if sug["status"] != "PENDING_APPROVAL":
            raise ValueError(f"Sugestão {suggestion_id} já revisada com status {sug['status']}.")

        ts = utc_now_iso(now)
        self._apply_patch(sug["proposed_patch"])
        sug["status"] = "APPROVED"
        sug["reviewed_by"] = approver
        sug["reviewed_at"] = ts
        sug["applied_at"] = ts
        self.storage.update_suggestion(sug)
        return sug

    def reject_suggestion(
        self,
        suggestion_id: str,
        rejector: str,
        reason: str = "",
        now: datetime | None = None,
    ) -> dict[str, Any]:
        if rejector not in self._allowed_approvers():
            raise ValueError(f'GOVERNANCE_APPROVAL_REQUIRED: Rejeitador inválido "{rejector}".')
        sug = self.storage.get_suggestion(suggestion_id)
        if not sug:
            raise ValueError(f"Sugestão não encontrada: {suggestion_id}")
        if sug["status"] != "PENDING_APPROVAL":
            raise ValueError(f"Sugestão {suggestion_id} já revisada com status {sug['status']}.")
        sug["status"] = "REJECTED"
        sug["reviewed_by"] = rejector
        sug["reviewed_at"] = utc_now_iso(now)
        sug["rejection_reason"] = reason
        self.storage.update_suggestion(sug)
        return sug

    def assert_and_apply_suggestion(self, suggestion_id: str) -> None:
        sug = self.storage.get_suggestion(suggestion_id)
        if not sug:
            raise ValueError(f"Sugestão não encontrada: {suggestion_id}")
        if sug["status"] != "APPROVED":
            raise PermissionError(
                f"GOVERNANCE_APPROVAL_REQUIRED: Sugestão {suggestion_id} está em {sug['status']} e não pode ser aplicada sem aprovação humana."
            )
        if not sug.get("applied_at"):
            self._apply_patch(sug["proposed_patch"])
            sug["applied_at"] = utc_now_iso(datetime.now(UTC))
            self.storage.update_suggestion(sug)

    def _apply_patch(self, patch: dict[str, Any]) -> None:
        kind = patch.get("kind")
        if kind == "UPDATE_ITEM_PRICE":
            item = self.config.catalog.find_item_by_id(str(patch["item_id"]))
            if not item:
                raise ValueError(f"Item não encontrado: {patch['item_id']}")
            item.price_brl = float(patch["new_price_brl"])
        elif kind == "TOGGLE_ITEM_AVAILABILITY":
            item = self.config.catalog.find_item_by_id(str(patch["item_id"]))
            if not item:
                raise ValueError(f"Item não encontrado: {patch['item_id']}")
            item.available = bool(patch["available"])
        elif kind == "UPDATE_PREP_LEAD_MINUTES":
            self.config.commercial_rules.min_prep_lead_minutes = int(patch["new_min_prep_lead_minutes"])
