import {
  AlertSeverity,
  FefoUrgency,
  HandoffReason,
  HandoffStatus,
  OrderStatus,
  PurchaseApprovalStatus,
} from '@/types/dashboard';

/**
 * Alinhamento semântico com agent/src/domain/types.ts e agent/src/flows/internal.ts
 * sem acoplar ou alterar os testes isolados de /agent.
 */
export type InternalApprover = 'geison' | 'lucas';

export type GovernanceSuggestionStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export type AgentHandoffReasonCode =
  | 'COMPLAINT'
  | 'OUT_OF_MENU'
  | 'ORDER_ISSUE'
  | 'REQUESTED_HUMAN';

export function toGovernanceStatus(status: PurchaseApprovalStatus): GovernanceSuggestionStatus {
  if (status === 'pendente') return 'PENDING_APPROVAL';
  if (status === 'recusado') return 'REJECTED';
  return 'APPROVED';
}

export function toAgentHandoffReason(reason: HandoffReason): AgentHandoffReasonCode {
  switch (reason) {
    case 'Reclamação':
      return 'COMPLAINT';
    case 'Fora do cardápio':
      return 'OUT_OF_MENU';
    case 'Problema no pedido':
      return 'ORDER_ISSUE';
    case 'Evento / Rodízio':
    case 'Cliente pediu pessoa':
    default:
      return 'REQUESTED_HUMAN';
  }
}

export type FilterTarget = 'alertas' | 'pedidos' | 'repasses' | 'fefo';

export interface DashboardFilters {
  alertas: 'todos' | AlertSeverity;
  pedidos: 'todos' | OrderStatus;
  repasses: 'todos' | HandoffStatus;
  fefo: 'todos' | FefoUrgency;
}

export interface OperationOrigin {
  actor: 'humano' | 'ia';
  confirmedBy?: string;
  actionName?: string;
}

export interface OperationResult {
  ok: boolean;
  message: string;
  blocked?: boolean;
}
