export type ScenarioKey = 'sexta' | 'semana' | 'mes';

export type TabKey =
  | 'visao-geral'
  | 'inbound'
  | 'pedidos'
  | 'outbound'
  | 'repasses'
  | 'estoque'
  | 'evolucao';

export type OrderStatus =
  | 'na-fila'
  | 'no-forno'
  | 'pronto'
  | 'retirado-pago';

export type StonePaymentMethod = 'Crédito (Stone)' | 'Débito (Stone)' | 'Pix Maquininha (Stone)';

export interface OrderItem {
  id: string;
  name: string;
  details: string;
  quantity: number;
  unitPrice: number;
  needsFill?: boolean; // preços/sabores reais do cardápio
}

export interface PickupOrder {
  id: string;
  code: string;
  customerName: string;
  customerPhoneMasked: string;
  items: OrderItem[];
  totalAmount: number;
  pickupTime: string;
  elapsedMinutes: number;
  status: OrderStatus;
  yunesSyncId: string;
  yunesLatencyMs: number;
  stoneMethod?: StonePaymentMethod;
  notes?: string;
  sourceChannel: 'WhatsApp IA' | 'WhatsApp Coexistência (Humano)';
  needsFill?: boolean;
}

export type AlertSeverity = 'critico' | 'atencao' | 'acao-aprovacao';

export interface SmartAlert {
  id: string;
  severity: AlertSeverity;
  title: string;
  description: string;
  metricBadge: string;
  targetTab: TabKey;
  actionLabel: string;
  timestamp: string;
  needsFill?: boolean;
  needsConfirm?: boolean;
}

export interface OperationPulseEvent {
  id: string;
  time: string;
  category: 'yunes' | 'whatsapp' | 'repasse' | 'stone' | 'governanca';
  title: string;
  detail: string;
  metaTag: string;
  isAiAction?: boolean;
  confirmedBy?: string;
}

export interface HourlyTrafficPoint {
  hour: string;
  conversas: number;
  pedidos: number;
  conversasMediaTerQui: number;
  pedidosMediaTerQui: number;
  receitaEstimada: number;
  isPeakWindow?: boolean;
}

export interface InboundFunnelStep {
  step: string;
  count: number;
  percentage: number;
  note: string;
}

export interface MenuMixItem {
  category: string;
  exampleItems: string;
  ordersCount: number;
  sharePercent: number;
  avgPrice: number;
  needsFill: boolean;
  note?: string;
}

export interface OutboundCampaign {
  id: string;
  group: 'recorrentes' | 'promocoes';
  title: string;
  segmentDescription: string;
  triggerRule: string;
  audienceCount: number;
  replyRate: number;
  pickupOrdersRecovered: number;
  estimatedRevenue: number;
  optOutRate: number;
  optOutRespectedPercent: number;
  messagePreview: string;
  needsFill?: boolean;
}

export type HandoffReason =
  | 'Evento / Rodízio'
  | 'Fora do cardápio'
  | 'Cliente pediu pessoa'
  | 'Problema no pedido'
  | 'Reclamação';

export type HandoffStatus = 'aguardando' | 'em-atendimento' | 'resolvido';

export interface HumanHandoff {
  id: string;
  code: string;
  customerName: string;
  customerPhoneMasked: string;
  reason: HandoffReason;
  aiSummary: string;
  timestamp: string;
  waitMinutes: number;
  status: HandoffStatus;
  assignedTo?: string;
  learnedRuleProposal?: string;
  convertedToRule?: boolean;
}

export interface HandoffWeeklyPoint {
  week: string;
  handoffRate: number;
  autonomousRate: number;
  milestone: string;
}

export interface TechnicalSheetIngredient {
  id: string;
  ingredient: string;
  unit: string;
  usagePerPizza: string;
  estimatedPickupConsumption: number;
  currentStock: number;
  coverageDays: number;
  rodizioStatus: 'confirmar-yunes';
  needsFill: boolean;
}

export type FefoUrgency = 'critico' | 'atencao' | 'ok';

export interface FefoBatch {
  id: string;
  lotCode: string;
  ingredient: string;
  quantityLabel: string;
  daysToExpire: number | null;
  expiryDateLabel: string;
  urgency: FefoUrgency;
  recommendedAction: string;
  needsFill?: boolean;
}

export type PurchaseApprovalStatus =
  | 'pendente'
  | 'aprovado-geison'
  | 'aprovado-lucas'
  | 'recusado';

export interface PurchaseSuggestion {
  id: string;
  itemName: string;
  unit: string;
  currentStock: number;
  minSafetyStock: number;
  suggestedQty: number;
  adjustedQty: number;
  unitCostEstimate: number;
  supplierMock: string;
  coverageDaysCurrent: number;
  justification: string;
  status: PurchaseApprovalStatus;
  decidedAt?: string;
  decisionNote?: string;
  needsFill: boolean;
  needsConfirm?: boolean;
}

export interface EvolutionPhase {
  id: 'fase-0' | 'fase-1' | 'fase-2' | 'fase-3';
  numberLabel: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  maturityPercent: number;
  deliverables: string[];
  routineImpact: {
    geison: string;
    lucas: string;
    taliene: string;
  };
  dependencies: Array<{
    text: string;
    type: 'preencher' | 'confirmar' | 'pronto';
  }>;
  metrics: Array<{
    label: string;
    target: string;
  }>;
}

export interface ScenarioDataset {
  key: ScenarioKey;
  label: string;
  shortLabel: string;
  periodCaption: string;
  beforeAfter: {
    beforeResponseTime: string;
    afterResponseTime: string;
    afterP90Time: string;
    contactsHandled: number;
    recoveredRevenue: number;
    recoveredOrdersEstimate: number;
  };
  kpis: {
    pickupOrders: number;
    pickupOrdersDelta: string;
    revenue: number;
    avgTicket: number;
    aiResolutionRate: number;
    aiAutonomousCount: number;
    avgResponseSeconds: number;
    p90ResponseSeconds: number;
  };
  inbound: {
    totalContacts: number;
    conversionRate: number;
    avgTicket: number;
    hourlySeries: HourlyTrafficPoint[];
    funnel: InboundFunnelStep[];
    menuMix: MenuMixItem[];
  };
  outbound: {
    totalSent: number;
    replyRate: number;
    optOutRate: number;
    optOutRespected: number;
    recoveredOrders: number;
    revenueGenerated: number;
  };
  handoffs: {
    totalHandoffs: number;
    handoffRate: number;
    avgCoexistenceTakeoverSeconds: number;
  };
}
