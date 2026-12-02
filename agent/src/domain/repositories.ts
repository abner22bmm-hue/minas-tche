import { randomUUID } from 'node:crypto';
import type {
  ConversationMessageRecord,
  ConversationSession,
  CustomerRecord,
  DraftOrder,
  HandoffReason,
  HandoffRecord,
  InternalAlert,
  InternalRecipient,
  SuggestionItem,
} from './types.js';
import { normalizePhone } from './phone.js';

export function createEmptyDraftOrder(orderSeqSeed?: string): DraftOrder {
  return {
    clientOrderId: `mt-${orderSeqSeed ?? randomUUID()}`,
    pizzas: [],
    beverages: [],
  };
}

export class InMemorySessionRepository {
  private readonly sessions = new Map<string, ConversationSession>();

  getOrCreate(rawPhone: string, nowIso: string, customerName?: string): ConversationSession {
    const phone = normalizePhone(rawPhone);
    const existing = this.sessions.get(phone);
    if (existing) {
      if (customerName && !existing.customerName) {
        existing.customerName = customerName;
      }
      return existing;
    }

    const session: ConversationSession = {
      customerPhone: phone,
      customerName,
      stage: 'IDLE',
      draftOrder: createEmptyDraftOrder(),
      outOfMenuAttempts: 0,
      messages: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.sessions.set(phone, session);
    return session;
  }

  get(rawPhone: string): ConversationSession | undefined {
    return this.sessions.get(normalizePhone(rawPhone));
  }

  appendMessage(rawPhone: string, msg: ConversationMessageRecord): void {
    const session = this.getOrCreate(rawPhone, msg.timestamp);
    session.messages.push(msg);
    session.updatedAt = msg.timestamp;
  }

  resetDraftForNewOrder(rawPhone: string, nowIso: string): ConversationSession {
    const session = this.getOrCreate(rawPhone, nowIso);
    session.stage = 'IDLE';
    session.draftOrder = createEmptyDraftOrder();
    session.pendingClarification = undefined;
    session.outOfMenuAttempts = 0;
    session.updatedAt = nowIso;
    return session;
  }

  listAll(): ConversationSession[] {
    return Array.from(this.sessions.values());
  }
}

export class InMemoryCustomerRepository {
  private readonly customers = new Map<string, CustomerRecord>();

  get(rawPhone: string): CustomerRecord | undefined {
    return this.customers.get(normalizePhone(rawPhone));
  }

  upsert(record: CustomerRecord): CustomerRecord {
    const phone = normalizePhone(record.phone);
    const normalized: CustomerRecord = {
      ...record,
      phone,
      typicalOrderDays: [...record.typicalOrderDays],
      orderHistory: [...record.orderHistory],
    };
    this.customers.set(phone, normalized);
    return normalized;
  }

  getOrCreate(rawPhone: string, name?: string): CustomerRecord {
    const phone = normalizePhone(rawPhone);
    const existing = this.customers.get(phone);
    if (existing) {
      if (name && !existing.name) {
        existing.name = name;
      }
      return existing;
    }

    const created: CustomerRecord = {
      phone,
      name,
      isExistingCustomer: false,
      hasConsent: false,
      optedOut: false,
      typicalOrderDays: [],
      orderHistory: [],
    };
    this.customers.set(phone, created);
    return created;
  }

  markOptOut(rawPhone: string, nowIso: string): CustomerRecord {
    const customer = this.getOrCreate(rawPhone);
    customer.optedOut = true;
    customer.optedOutAt = nowIso;
    customer.hasConsent = false;
    return customer;
  }

  recordCompletedOrder(
    rawPhone: string,
    entry: {
      yunesOrderId: string;
      pickupCode: string;
      totalBrl: number;
      createdAt: string;
      summary: string;
      customerName?: string;
    },
  ): CustomerRecord {
    const customer = this.getOrCreate(rawPhone, entry.customerName);
    customer.isExistingCustomer = true;
    customer.hasConsent = true;
    customer.lastOrderAt = entry.createdAt;
    customer.orderHistory.push({
      yunesOrderId: entry.yunesOrderId,
      pickupCode: entry.pickupCode,
      totalBrl: entry.totalBrl,
      createdAt: entry.createdAt,
      summary: entry.summary,
    });
    return customer;
  }

  listAll(): CustomerRecord[] {
    return Array.from(this.customers.values());
  }
}

export class InMemoryHandoffRepository {
  private readonly records: HandoffRecord[] = [];
  private seq = 0;

  create(input: Omit<HandoffRecord, 'id'>): HandoffRecord {
    this.seq += 1;
    const record: HandoffRecord = {
      id: `hoff-${String(this.seq).padStart(4, '0')}`,
      ...input,
      recentMessages: input.recentMessages.map((m) => ({ ...m })),
      secondaryReasons: [...input.secondaryReasons],
    };
    this.records.push(record);
    return record;
  }

  listAll(): HandoffRecord[] {
    return this.records.map((r) => ({ ...r }));
  }

  findByCustomer(rawPhone: string): HandoffRecord[] {
    const phone = normalizePhone(rawPhone);
    return this.records.filter((r) => r.customerPhone === phone);
  }

  countByReason(): Record<HandoffReason, number> {
    const counts: Record<HandoffReason, number> = {
      COMPLAINT: 0,
      OUT_OF_MENU: 0,
      ORDER_ISSUE: 0,
      REQUESTED_HUMAN: 0,
    };
    for (const r of this.records) {
      counts[r.reason] += 1;
    }
    return counts;
  }
}

export class InMemoryGovernanceRepository {
  private readonly alerts: InternalAlert[] = [];
  private readonly suggestions = new Map<string, SuggestionItem>();
  private readonly appliedFaqResponses = new Map<string, string>();
  private readonly purchasingBacklog: { item: string; action: string; approvedAt: string }[] = [];
  private alertSeq = 0;
  private suggestionSeq = 0;

  addAlert(input: Omit<InternalAlert, 'id'>): InternalAlert {
    this.alertSeq += 1;
    const alert: InternalAlert = {
      id: `alert-${String(this.alertSeq).padStart(4, '0')}`,
      ...input,
    };
    this.alerts.push(alert);
    return alert;
  }

  listAlerts(recipient?: InternalRecipient): InternalAlert[] {
    if (!recipient) {
      return [...this.alerts];
    }
    return this.alerts.filter((a) => a.recipient === recipient);
  }

  createSuggestion(
    input: Omit<SuggestionItem, 'id' | 'status' | 'reviewedBy' | 'reviewedAt' | 'appliedAt'>,
  ): SuggestionItem {
    this.suggestionSeq += 1;
    const item: SuggestionItem = {
      id: `sug-${String(this.suggestionSeq).padStart(4, '0')}`,
      ...input,
      status: 'PENDING_APPROVAL',
    };
    this.suggestions.set(item.id, item);
    return { ...item };
  }

  getSuggestion(id: string): SuggestionItem | undefined {
    const item = this.suggestions.get(id);
    return item ? { ...item } : undefined;
  }

  updateSuggestion(item: SuggestionItem): void {
    this.suggestions.set(item.id, { ...item });
  }

  listSuggestions(status?: SuggestionItem['status']): SuggestionItem[] {
    const all = Array.from(this.suggestions.values());
    return (status ? all.filter((s) => s.status === status) : all).map((s) => ({ ...s }));
  }

  setApprovedFaq(topicKey: string, text: string): void {
    this.appliedFaqResponses.set(topicKey, text);
  }

  getApprovedFaq(topicKey: string): string | undefined {
    return this.appliedFaqResponses.get(topicKey);
  }

  addApprovedPurchasingNote(item: string, action: string, approvedAt: string): void {
    this.purchasingBacklog.push({ item, action, approvedAt });
  }

  listApprovedPurchasingNotes(): { item: string; action: string; approvedAt: string }[] {
    return [...this.purchasingBacklog];
  }
}
