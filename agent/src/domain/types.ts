import type {
  PizzaAddonOption,
  PizzaFlavor,
  StuffedCrustOption,
} from '../config/catalog.js';

export type HandoffReason =
  | 'COMPLAINT'
  | 'OUT_OF_MENU'
  | 'ORDER_ISSUE'
  | 'REQUESTED_HUMAN';

export interface DraftPizzaFlavorPart {
  id: string;
  name: string;
  fraction: 1 | 0.5;
}

export interface DraftPizzaItem {
  id: string;
  quantity: number;
  flavors: DraftPizzaFlavorPart[];
  crust?: {
    id: string;
    name: string;
    priceBrl: number;
  };
  addons: {
    id: string;
    name: string;
    priceBrl: number;
  }[];
  notes?: string;
  unitPriceBrl: number;
}

export interface DraftBeverageItem {
  id: string;
  beverageId: string;
  name: string;
  quantity: number;
  unitPriceBrl: number;
}

export interface DraftOrder {
  clientOrderId: string;
  pizzas: DraftPizzaItem[];
  beverages: DraftBeverageItem[];
  pickupTime?: string;
  pickupDate?: string;
  generalNotes?: string;
}

export type ClarificationType =
  | 'FLAVOR_SPLIT'
  | 'BEVERAGE_VARIANT'
  | 'CONTRADICTORY_NOTES'
  | 'MISSING_PICKUP_TIME'
  | 'REPEAT_LAST_ORDER';

export interface PendingClarification {
  type: ClarificationType;
  candidateFlavors?: PizzaFlavor[];
  candidateCrust?: StuffedCrustOption;
  candidateAddons?: PizzaAddonOption[];
  candidateNotes?: string;
  candidateQuantity?: number;
  beverageFamily?: 'COCA' | 'GUARANA';
  pendingNotesConflict?: string[];
  candidateRawText?: string;
  promptAsked: string;
}

export type ConversationStage =
  | 'IDLE'
  | 'COLLECTING_ORDER'
  | 'CLARIFYING'
  | 'AWAITING_PICKUP_TIME'
  | 'AWAITING_CONFIRMATION'
  | 'COMPLETED';

export interface ConversationMessageRecord {
  id: string;
  role: 'CUSTOMER' | 'AI' | 'HUMAN_OPERATOR';
  text: string;
  timestamp: string;
}

export interface ConversationSession {
  customerPhone: string;
  customerName?: string;
  stage: ConversationStage;
  draftOrder: DraftOrder;
  pendingClarification?: PendingClarification;
  lastOrderId?: string;
  lastPickupCode?: string;
  outOfMenuAttempts: number;
  messages: ConversationMessageRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface CustomerOrderHistoryEntry {
  yunesOrderId: string;
  pickupCode: string;
  totalBrl: number;
  createdAt: string;
  summary: string;
}

export interface CustomerRecord {
  phone: string;
  name?: string;
  isExistingCustomer: boolean;
  hasConsent: boolean;
  optedOut: boolean;
  optedOutAt?: string;
  /** Dias da semana recorrentes (0=Dom..6=Sab) */
  typicalOrderDays: number[];
  orderHistory: CustomerOrderHistoryEntry[];
  lastOrderAt?: string;
  lastOutboundAt?: string;
}

export interface HandoffRecord {
  id: string;
  customerPhone: string;
  customerName?: string;
  reason: HandoffReason;
  secondaryReasons: HandoffReason[];
  triggeredBy:
    | 'SENTIMENT_HEURISTIC'
    | 'RULE_OUT_OF_MENU'
    | 'RULE_ORDER_ISSUE'
    | 'RULE_REQUESTED_HUMAN'
    | 'YUNES_FAILURE';
  sentimentScore: number;
  summary: string;
  recentMessages: ConversationMessageRecord[];
  createdAt: string;
  resolvedAt?: string;
}

export type InternalRecipient = 'geison' | 'lucas';

export type InternalAlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface InternalAlert {
  id: string;
  recipient: InternalRecipient;
  category:
    | 'MISSING_INFO'
    | 'HANDOFF_ESCALATION'
    | 'YUNES_ERROR'
    | 'COMPLAINT_CRITICAL'
    | 'DAILY_SUMMARY'
    | 'GOVERNANCE';
  severity: InternalAlertSeverity;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type SuggestionCategory =
  | 'MENU_UPDATE'
  | 'RULE_CHANGE'
  | 'RESPONSE_TEMPLATE'
  | 'PHASE2_PURCHASING';

export type SuggestionStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export type SuggestionPatch =
  | {
      kind: 'UPDATE_FLAVOR_PRICE';
      flavorId: string;
      newPriceLargeBrl: number;
    }
  | {
      kind: 'TOGGLE_FLAVOR_AVAILABILITY';
      flavorId: string;
      available: boolean;
    }
  | {
      kind: 'UPDATE_PREP_LEAD_MINUTES';
      newMinPrepLeadMinutes: number;
    }
  | {
      kind: 'ADD_RESPONSE_FAQ';
      topicKey: string;
      responseText: string;
    }
  | {
      kind: 'PHASE2_PURCHASING_RECOMMENDATION';
      ingredientOrItem: string;
      recommendedAction: string;
    };

export interface SuggestionItem {
  id: string;
  category: SuggestionCategory;
  title: string;
  description: string;
  proposedBy: 'AI_AGENT' | 'LUCAS' | 'GEISON';
  status: SuggestionStatus;
  proposedPatch: SuggestionPatch;
  createdAt: string;
  reviewedBy?: InternalRecipient;
  reviewedAt?: string;
  rejectionReason?: string;
  appliedAt?: string;
}

export interface AgentMetricsSnapshot {
  totalInboundMessages: number;
  totalCustomerConversations: number;
  ordersSubmitted: number;
  estimatedRevenueBrl: number;
  averageTicketBrl: number;
  aiResolvedConversations: number;
  handoffCount: number;
  handoffsByReason: Record<HandoffReason, number>;
  echoPausesCount: number;
  outboundSentCount: number;
  outboundBlockedCount: number;
  optOutCount: number;
  averageResponseTimeMs: number;
}
