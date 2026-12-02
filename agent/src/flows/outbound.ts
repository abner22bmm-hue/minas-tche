import type { RestaurantConfig } from '../config/restaurant.js';
import { normalizeTextForMatching } from '../domain/phone.js';
import { InMemoryCustomerRepository } from '../domain/repositories.js';
import type { CustomerRecord } from '../domain/types.js';
import type { MetaWhatsAppClient } from '../meta/client.js';

export interface ZonedDateInfo {
  dateStr: string;
  dayOfWeek: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  timeMinutes: number;
  timeStr: string;
}

const WEEKDAY_MAP: Record<string, 0 | 1 | 2 | 3 | 4 | 5 | 6> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getZonedDateInfo(
  date: Date,
  timezone = 'America/Sao_Paulo',
): ZonedDateInfo {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  const weekdayStr = get('weekday');
  let hour = Number(get('hour'));
  if (hour === 24) {
    hour = 0;
  }
  const minute = Number(get('minute'));

  return {
    dateStr: `${year}-${month}-${day}`,
    dayOfWeek: WEEKDAY_MAP[weekdayStr] ?? 5,
    timeMinutes: hour * 60 + minute,
    timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/**
 * Detecta comandos inequívocos de opt-out sem confundir com observações de pedido
 * (ex.: "não quero cebola" ou "não quero borda").
 */
export function isOptOutCommand(rawText: string): boolean {
  const normalized = normalizeTextForMatching(rawText).replace(/[.!,?]+$/g, '').trim();

  if (
    /^(parar|pare|sair|stop|descadastrar|remover|cancelar mensagens|parar mensagens|nao quero|nao quero mais)$/.test(
      normalized,
    )
  ) {
    return true;
  }

  if (
    /\b(parar de receber|nao quero receber|cancelar notificacoes|remover meu numero|sair da lista)\b/.test(
      normalized,
    )
  ) {
    return true;
  }

  return false;
}

export interface OutboundCopyValidationResult {
  valid: boolean;
  violations: string[];
}

const MANIPULATIVE_COPY_PATTERNS: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /\b(ultima chance|so hoje ou nunca|ultimo aviso|acabando em \d+ minutos)\b/,
    reason: 'Falsa urgência ou pressão temporal manipuladora',
  },
  {
    pattern: /\b(vai perder|nao deixe passar|corre agora|se voce nao pedir|imperdivel|compre ja)\b/,
    reason: 'Linguagem coercitiva ou manipuladora',
  },
  {
    pattern: /\b(delivery|entregamos na sua casa|frete gratis|taxa gratis)\b/,
    reason: 'Promessa proibida de delivery (casa opera somente retirada no balcão)',
  },
  {
    pattern: /\b(pague no pix|via pix|chave pix|link de pagamento|pagar no app)\b/,
    reason: 'Promessa proibida de Pix/pagamento online (somente maquininha Stone na retirada)',
  },
];

/**
 * Garante tom respeitoso, útil e alinhado às regras reais do Minas Tchê.
 */
export function validateOutboundCopy(rawText: string): OutboundCopyValidationResult {
  const normalized = normalizeTextForMatching(rawText);
  const violations: string[] = [];

  for (const rule of MANIPULATIVE_COPY_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      violations.push(rule.reason);
    }
  }

  if (/!{3,}/.test(rawText)) {
    violations.push('Excesso de exclamações agressivas (!!!)');
  }

  const cleanedForCaps = rawText.replace(/\[PREENCHER[^\]]*\]/g, '');
  const letters = cleanedForCaps.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  if (letters.length >= 20) {
    const upperCount = letters.replace(/[^A-ZÀ-Ý]/g, '').length;
    if (upperCount / letters.length > 0.5) {
      violations.push('Uso excessivo de CAIXA ALTA (tom agressivo)');
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

export type OutboundBlockReason =
  | 'OPTED_OUT'
  | 'NOT_EXISTING_CUSTOMER'
  | 'NO_CONSENT'
  | 'NOT_USUAL_DAY'
  | 'BEFORE_TRIGGER_TIME'
  | 'ALREADY_ORDERED_TODAY'
  | 'COOLDOWN_ACTIVE'
  | 'COMPLIANCE_VIOLATION';

export interface OutboundDecision {
  phone: string;
  sent: boolean;
  reason?: OutboundBlockReason;
  messageId?: string;
  violations?: string[];
}

export interface OutboundCampaignReport {
  campaignType: 'RECURRING_REMINDER' | 'OWN_BASE_PROMOTION';
  sentCount: number;
  blockedCount: number;
  decisions: OutboundDecision[];
}

function parseHHMMToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr ?? 0) * 60 + Number(mStr ?? 0);
}

export class OutboundFlow {
  private readonly config: RestaurantConfig;
  private readonly customerRepo: InMemoryCustomerRepository;
  private readonly metaClient: MetaWhatsAppClient;
  private sentCount = 0;
  private blockedCount = 0;
  private optOutCount = 0;

  constructor(params: {
    config: RestaurantConfig;
    customerRepo: InMemoryCustomerRepository;
    metaClient: MetaWhatsAppClient;
  }) {
    this.config = params.config;
    this.customerRepo = params.customerRepo;
    this.metaClient = params.metaClient;
  }

  async handleInboundOptOut(
    customerPhone: string,
    replyToMessageId?: string,
    now: Date = new Date(),
  ): Promise<string> {
    this.customerRepo.markOptOut(customerPhone, now.toISOString());
    this.optOutCount += 1;

    const replyText =
      'Tudo certo! Respeitamos sua preferência e você não receberá mais lembretes ou promoções do Minas Tchê. ' +
      'Quando quiser fazer um pedido para retirada no balcão, é só chamar por aqui.';

    await this.metaClient.sendTextMessage(customerPhone, replyText, {
      replyToMessageId,
      metadata: { optOutConfirmed: true },
    });

    return replyText;
  }

  private hasOrderedOnLocalDate(
    customer: CustomerRecord,
    localDateStr: string,
  ): boolean {
    if (customer.lastOrderAt) {
      const lastOrderLocal = getZonedDateInfo(
        new Date(customer.lastOrderAt),
        this.config.timezone,
      );
      if (lastOrderLocal.dateStr === localDateStr) {
        return true;
      }
    }

    return customer.orderHistory.some((order) => {
      const orderLocal = getZonedDateInfo(
        new Date(order.createdAt),
        this.config.timezone,
      );
      return orderLocal.dateStr === localDateStr;
    });
  }

  private isInCooldown(customer: CustomerRecord, now: Date): boolean {
    if (!customer.lastOutboundAt) {
      return false;
    }
    const elapsedMs = now.getTime() - new Date(customer.lastOutboundAt).getTime();
    const cooldownMs = this.config.outbound.cooldownDays * 24 * 60 * 60 * 1000;
    return elapsedMs < cooldownMs;
  }

  /**
   * Caso 1: Lembrete gentil para clientes recorrentes que ainda não pediram
   * no dia de costume (ex.: sexta-feira após horário-gatilho).
   */
  async runRecurringReminderCampaign(params?: {
    now?: Date;
    customers?: CustomerRecord[];
  }): Promise<OutboundCampaignReport> {
    const now = params?.now ?? new Date();
    const customers = params?.customers ?? this.customerRepo.listAll();
    const localNow = getZonedDateInfo(now, this.config.timezone);
    const triggerMinutes = parseHHMMToMinutes(
      this.config.outbound.recurringReminderTriggerTime,
    );

    const decisions: OutboundDecision[] = [];
    let campaignSent = 0;
    let campaignBlocked = 0;

    if (localNow.timeMinutes < triggerMinutes) {
      for (const customer of customers) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'BEFORE_TRIGGER_TIME',
        });
      }
      return {
        campaignType: 'RECURRING_REMINDER',
        sentCount: 0,
        blockedCount: campaignBlocked,
        decisions,
      };
    }

    for (const customer of customers) {
      if (customer.optedOut) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({ phone: customer.phone, sent: false, reason: 'OPTED_OUT' });
        continue;
      }

      if (!customer.isExistingCustomer) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'NOT_EXISTING_CUSTOMER',
        });
        continue;
      }

      if (!customer.hasConsent) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({ phone: customer.phone, sent: false, reason: 'NO_CONSENT' });
        continue;
      }

      if (!customer.typicalOrderDays.includes(localNow.dayOfWeek)) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({ phone: customer.phone, sent: false, reason: 'NOT_USUAL_DAY' });
        continue;
      }

      if (this.hasOrderedOnLocalDate(customer, localNow.dateStr)) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'ALREADY_ORDERED_TODAY',
        });
        continue;
      }

      if (this.isInCooldown(customer, now)) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'COOLDOWN_ACTIVE',
        });
        continue;
      }

      const greetingName = customer.name ? `, ${customer.name}` : '';
      const messageBody =
        `Boa noite${greetingName}! Passando para lembrar com carinho que o forno do Minas Tchê ` +
        `já está aceso hoje para pedidos de pizza grande com retirada no balcão e pagamento na maquininha Stone. ` +
        `Se quiser já reservar seu horário de retirada, é só responder por aqui. ` +
        `(Caso não queira receber lembretes, responda PARAR.)`;

      const compliance = validateOutboundCopy(messageBody);
      if (!compliance.valid) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'COMPLIANCE_VIOLATION',
          violations: compliance.violations,
        });
        continue;
      }

      const response = await this.metaClient.sendTemplateMessage(
        customer.phone,
        this.config.outbound.recurringTemplateName,
        this.config.outbound.templateLanguageCode,
        [
          {
            type: 'body',
            parameters: [{ type: 'text', text: customer.name ?? 'cliente' }],
          },
        ],
        {
          renderedPreviewText: messageBody,
          metadata: { campaignType: 'RECURRING_REMINDER' },
        },
      );

      customer.lastOutboundAt = now.toISOString();
      this.customerRepo.upsert(customer);

      campaignSent += 1;
      this.sentCount += 1;
      decisions.push({
        phone: customer.phone,
        sent: true,
        messageId: response.messages[0]?.id,
      });
    }

    return {
      campaignType: 'RECURRING_REMINDER',
      sentCount: campaignSent,
      blockedCount: campaignBlocked,
      decisions,
    };
  }

  /**
   * Caso 2: Promoções exclusivamente para quem já é cliente da base própria,
   * com bloqueio rígido de opt-out e validação anti-manipulação.
   */
  async sendPromotionalCampaign(params: {
    promoTitle: string;
    promoMessage: string;
    now?: Date;
    customers?: CustomerRecord[];
  }): Promise<OutboundCampaignReport> {
    const now = params.now ?? new Date();
    const customers = params.customers ?? this.customerRepo.listAll();
    const decisions: OutboundDecision[] = [];

    const fullCopy = `${params.promoTitle} — ${params.promoMessage} (Retirada no balcão, pagamento na Stone. Para sair, responda PARAR.)`;
    const copyValidation = validateOutboundCopy(fullCopy);

    if (!copyValidation.valid) {
      for (const customer of customers) {
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'COMPLIANCE_VIOLATION',
          violations: copyValidation.violations,
        });
      }
      return {
        campaignType: 'OWN_BASE_PROMOTION',
        sentCount: 0,
        blockedCount: customers.length,
        decisions,
      };
    }

    let campaignSent = 0;
    let campaignBlocked = 0;

    for (const customer of customers) {
      if (customer.optedOut) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({ phone: customer.phone, sent: false, reason: 'OPTED_OUT' });
        continue;
      }

      if (!customer.isExistingCustomer) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'NOT_EXISTING_CUSTOMER',
        });
        continue;
      }

      if (!customer.hasConsent) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({ phone: customer.phone, sent: false, reason: 'NO_CONSENT' });
        continue;
      }

      if (this.isInCooldown(customer, now)) {
        campaignBlocked += 1;
        this.blockedCount += 1;
        decisions.push({
          phone: customer.phone,
          sent: false,
          reason: 'COOLDOWN_ACTIVE',
        });
        continue;
      }

      const response = await this.metaClient.sendTemplateMessage(
        customer.phone,
        this.config.outbound.promoTemplateName,
        this.config.outbound.templateLanguageCode,
        [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: customer.name ?? 'cliente' },
              { type: 'text', text: params.promoMessage },
            ],
          },
        ],
        {
          renderedPreviewText: fullCopy,
          metadata: {
            campaignType: 'OWN_BASE_PROMOTION',
            promoTitle: params.promoTitle,
          },
        },
      );

      customer.lastOutboundAt = now.toISOString();
      this.customerRepo.upsert(customer);

      campaignSent += 1;
      this.sentCount += 1;
      decisions.push({
        phone: customer.phone,
        sent: true,
        messageId: response.messages[0]?.id,
      });
    }

    return {
      campaignType: 'OWN_BASE_PROMOTION',
      sentCount: campaignSent,
      blockedCount: campaignBlocked,
      decisions,
    };
  }

  getStats(): { sentCount: number; blockedCount: number; optOutCount: number } {
    return {
      sentCount: this.sentCount,
      blockedCount: this.blockedCount,
      optOutCount: this.optOutCount,
    };
  }
}
