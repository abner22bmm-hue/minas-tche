import { z } from 'zod';
import {
  FefoBatch,
  HumanHandoff,
  PickupOrder,
  PurchaseSuggestion,
  ScenarioDataset,
  ScenarioKey,
  TabKey,
} from '@/types/dashboard';
import { DashboardFilters, toAgentHandoffReason, toGovernanceStatus } from '@/lib/operations/types';
import { ScenarioKeySchema, TabKeySchema } from '@/lib/ai/actions';

/**
 * Snapshot operacional estritamente SEM dados pessoais (zero PII):
 * nunca inclui nome de cliente, telefone (mesmo mascarado) ou mensagem privada.
 */
export const SafeDashboardContextSchema = z.object({
  activeTab: TabKeySchema,
  scenarioKey: ScenarioKeySchema,
  scenarioLabel: z.string(),
  filters: z.object({
    alertas: z.string(),
    pedidos: z.string(),
    repasses: z.string(),
    fefo: z.string(),
  }),
  kpis: z.object({
    pickupOrders: z.number(),
    revenueBrl: z.number(),
    avgTicketBrl: z.number(),
    aiResolutionRate: z.number(),
    avgResponseSeconds: z.number(),
    p90ResponseSeconds: z.number(),
    recoveredRevenueBrl: z.number(),
    recoveredOrdersEstimate: z.number(),
    inboundContacts: z.number(),
    inboundConversionRate: z.number(),
    handoffRate: z.number(),
    outboundOptOutRespected: z.number(),
  }),
  activeOrders: z.array(
    z.object({
      code: z.string(),
      status: z.string(),
      pickupTime: z.string(),
      elapsedMinutes: z.number(),
      totalAmount: z.number(),
      itemCount: z.number(),
      yunesSyncId: z.string(),
    })
  ),
  openHandoffs: z.array(
    z.object({
      code: z.string(),
      reason: z.string(),
      agentReasonCode: z.string(),
      status: z.string(),
      waitMinutes: z.number(),
      hasRuleProposal: z.boolean(),
      convertedToRule: z.boolean(),
    })
  ),
  purchaseSuggestions: z.array(
    z.object({
      id: z.string(),
      itemName: z.string(),
      unit: z.string(),
      suggestedQty: z.number(),
      adjustedQty: z.number(),
      unitCostEstimate: z.number(),
      coverageDaysCurrent: z.number(),
      status: z.string(),
      governanceStatus: z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED']),
    })
  ),
  criticalFefoLots: z.array(
    z.object({
      lotCode: z.string(),
      ingredient: z.string(),
      daysToExpire: z.number().nullable(),
      urgency: z.string(),
    })
  ),
});

export type SafeDashboardContext = z.infer<typeof SafeDashboardContextSchema>;

export function buildSafeDashboardContext(params: {
  activeTab: TabKey;
  scenarioKey: ScenarioKey;
  scenario: ScenarioDataset;
  filters: DashboardFilters;
  orders: PickupOrder[];
  handoffs: HumanHandoff[];
  purchaseSuggestions: PurchaseSuggestion[];
  fefoBatches: FefoBatch[];
}): SafeDashboardContext {
  const { activeTab, scenarioKey, scenario, filters, orders, handoffs, purchaseSuggestions, fefoBatches } =
    params;

  // Sanitização explícita: nenhum nome ou telefone de cliente entra no contexto enviado à IA.
  return {
    activeTab,
    scenarioKey,
    scenarioLabel: scenario.label,
    filters: { ...filters },
    kpis: {
      pickupOrders: scenario.kpis.pickupOrders,
      revenueBrl: scenario.kpis.revenue,
      avgTicketBrl: scenario.kpis.avgTicket,
      aiResolutionRate: scenario.kpis.aiResolutionRate,
      avgResponseSeconds: scenario.kpis.avgResponseSeconds,
      p90ResponseSeconds: scenario.kpis.p90ResponseSeconds,
      recoveredRevenueBrl: scenario.beforeAfter.recoveredRevenue,
      recoveredOrdersEstimate: scenario.beforeAfter.recoveredOrdersEstimate,
      inboundContacts: scenario.inbound.totalContacts,
      inboundConversionRate: scenario.inbound.conversionRate,
      handoffRate: scenario.handoffs.handoffRate,
      outboundOptOutRespected: scenario.outbound.optOutRespected,
    },
    activeOrders: orders.map((o) => ({
      code: o.code,
      status: o.status,
      pickupTime: o.pickupTime,
      elapsedMinutes: o.elapsedMinutes,
      totalAmount: o.totalAmount,
      itemCount: o.items.reduce((acc, item) => acc + item.quantity, 0),
      yunesSyncId: o.yunesSyncId,
    })),
    openHandoffs: handoffs.map((h) => ({
      code: h.code,
      reason: h.reason,
      agentReasonCode: toAgentHandoffReason(h.reason),
      status: h.status,
      waitMinutes: h.waitMinutes,
      hasRuleProposal: Boolean(h.learnedRuleProposal),
      convertedToRule: Boolean(h.convertedToRule),
    })),
    purchaseSuggestions: purchaseSuggestions.map((p) => ({
      id: p.id,
      itemName: p.itemName,
      unit: p.unit,
      suggestedQty: p.suggestedQty,
      adjustedQty: p.adjustedQty,
      unitCostEstimate: p.unitCostEstimate,
      coverageDaysCurrent: p.coverageDaysCurrent,
      status: p.status,
      governanceStatus: toGovernanceStatus(p.status),
    })),
    criticalFefoLots: fefoBatches
      .filter((b) => b.urgency === 'critico' || b.urgency === 'atencao')
      .map((b) => ({
        lotCode: b.lotCode,
        ingredient: b.ingredient,
        daysToExpire: b.daysToExpire,
        urgency: b.urgency,
      })),
  };
}
