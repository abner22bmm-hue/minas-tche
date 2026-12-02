import { performance } from 'node:perf_hooks';
import {
  MockYunesAdapter,
  type YunesAdapter,
} from './adapters/yunes/index.js';
import {
  createMockCatalog,
  type CatalogConfig,
} from './config/catalog.js';
import {
  createDefaultRestaurantConfig,
  type RestaurantConfig,
} from './config/restaurant.js';
import { normalizePhone } from './domain/phone.js';
import {
  InMemoryCustomerRepository,
  InMemoryGovernanceRepository,
  InMemoryHandoffRepository,
  InMemorySessionRepository,
} from './domain/repositories.js';
import type {
  AgentMetricsSnapshot,
  HandoffRecord,
  InternalRecipient,
  SuggestionItem,
} from './domain/types.js';
import {
  HandoffFlow,
  detectHandoffTrigger,
} from './flows/handoff.js';
import { InboundFlow } from './flows/inbound.js';
import {
  InternalChannelFlow,
  type DailySummaryDispatchResult,
  type MissingOperationalInfoInput,
  type ProposeSuggestionInput,
} from './flows/internal.js';
import {
  OutboundFlow,
  isOptOutCommand,
  type OutboundCampaignReport,
} from './flows/outbound.js';
import {
  CoexistenceManager,
  MockMetaWhatsAppClient,
  parseMetaWebhookEvents,
  verifyWebhookChallenge,
  verifyWebhookSignature,
  type CoexistenceMode,
  type MetaWebhookPayload,
  type MetaWhatsAppClient,
  type WebhookChallengeQuery,
  type WebhookChallengeResult,
} from './meta/index.js';

export interface OrchestratorOptions {
  config?: RestaurantConfig;
  catalog?: CatalogConfig;
  metaClient?: MetaWhatsAppClient;
  yunesAdapter?: YunesAdapter;
  sessionRepo?: InMemorySessionRepository;
  customerRepo?: InMemoryCustomerRepository;
  handoffRepo?: InMemoryHandoffRepository;
  governanceRepo?: InMemoryGovernanceRepository;
  coexistence?: CoexistenceManager;
}

export interface ProcessWebhookOptions {
  signatureHeader?: string;
  verifySignature?: boolean;
  now?: Date;
}

export interface ProcessedEventSummary {
  messageId: string;
  customerPhone: string;
  action:
    | 'AI_REPLIED'
    | 'HANDOFF_TRIGGERED'
    | 'OPT_OUT_CONFIRMED'
    | 'IGNORED_PAUSED'
    | 'HUMAN_ECHO_PAUSED'
    | 'DUPLICATE_IGNORED'
    | 'STATUS_RECORDED';
  coexistenceMode?: CoexistenceMode;
  replyText?: string;
  orderSubmitted?: {
    yunesOrderId: string;
    pickupCode: string;
    totalBrl: number;
  };
  handoffRecord?: HandoffRecord;
}

export interface ProcessWebhookResult {
  accepted: boolean;
  statusCode: 200 | 400 | 401;
  error?: string;
  events: ProcessedEventSummary[];
}

export class WhatsAppAgentOrchestrator {
  readonly config: RestaurantConfig;
  readonly catalog: CatalogConfig;
  readonly metaClient: MetaWhatsAppClient;
  readonly yunesAdapter: YunesAdapter;
  readonly sessionRepo: InMemorySessionRepository;
  readonly customerRepo: InMemoryCustomerRepository;
  readonly handoffRepo: InMemoryHandoffRepository;
  readonly governanceRepo: InMemoryGovernanceRepository;
  readonly coexistence: CoexistenceManager;

  readonly internalChannel: InternalChannelFlow;
  readonly handoffFlow: HandoffFlow;
  readonly outboundFlow: OutboundFlow;
  readonly inboundFlow: InboundFlow;

  private readonly processedInboundIds = new Set<string>();
  private totalInboundMessages = 0;
  private totalResponseTimeMs = 0;
  private responseCount = 0;
  private ordersSubmitted = 0;
  private estimatedRevenueBrl = 0;
  private missingInfoCount = 0;

  constructor(options: OrchestratorOptions = {}) {
    this.config = options.config ?? createDefaultRestaurantConfig();
    this.catalog = options.catalog ?? createMockCatalog();
    this.metaClient = options.metaClient ?? new MockMetaWhatsAppClient();
    this.yunesAdapter =
      options.yunesAdapter ??
      new MockYunesAdapter({
        catalog: this.catalog,
        storeCode: this.config.yunes.storeCode,
      });

    this.sessionRepo = options.sessionRepo ?? new InMemorySessionRepository();
    this.customerRepo = options.customerRepo ?? new InMemoryCustomerRepository();
    this.handoffRepo = options.handoffRepo ?? new InMemoryHandoffRepository();
    this.governanceRepo =
      options.governanceRepo ?? new InMemoryGovernanceRepository();
    this.coexistence =
      options.coexistence ??
      new CoexistenceManager({
        echoPauseCooldownMinutes: this.config.meta.echoPauseCooldownMinutes,
      });

    this.internalChannel = new InternalChannelFlow({
      config: this.config,
      catalog: this.catalog,
      governanceRepo: this.governanceRepo,
      handoffRepo: this.handoffRepo,
    });

    this.handoffFlow = new HandoffFlow({
      handoffRepo: this.handoffRepo,
      coexistence: this.coexistence,
      metaClient: this.metaClient,
      internalChannel: this.internalChannel,
    });

    this.outboundFlow = new OutboundFlow({
      config: this.config,
      customerRepo: this.customerRepo,
      metaClient: this.metaClient,
    });

    this.inboundFlow = new InboundFlow({
      config: this.config,
      catalog: this.catalog,
      yunesAdapter: this.yunesAdapter,
      customerRepo: this.customerRepo,
      governanceRepo: this.governanceRepo,
      metaClient: this.metaClient,
      handoffFlow: this.handoffFlow,
      internalChannel: this.internalChannel,
    });
  }

  verifyWebhookGet(query: WebhookChallengeQuery): WebhookChallengeResult {
    return verifyWebhookChallenge(query, this.config.meta.webhookVerifyToken);
  }

  async processMetaWebhook(
    payloadOrRaw: MetaWebhookPayload | string | Buffer,
    options: ProcessWebhookOptions = {},
  ): Promise<ProcessWebhookResult> {
    let rawString: string | Buffer | undefined;
    let payload: MetaWebhookPayload;

    if (typeof payloadOrRaw === 'string' || Buffer.isBuffer(payloadOrRaw)) {
      rawString = payloadOrRaw;
      try {
        payload = JSON.parse(payloadOrRaw.toString('utf8')) as MetaWebhookPayload;
      } catch {
        return {
          accepted: false,
          statusCode: 400,
          error: 'JSON inválido no payload do webhook Meta.',
          events: [],
        };
      }
    } else {
      payload = payloadOrRaw;
      rawString = JSON.stringify(payloadOrRaw);
    }

    if (options.verifySignature) {
      const validSig = verifyWebhookSignature(
        rawString,
        options.signatureHeader,
        this.config.meta.appSecret,
      );
      if (!validSig) {
        return {
          accepted: false,
          statusCode: 401,
          error: 'Assinatura X-Hub-Signature-256 inválida.',
          events: [],
        };
      }
    }

    const parsedEvents = parseMetaWebhookEvents(payload);
    const results: ProcessedEventSummary[] = [];

    for (const event of parsedEvents) {
      const eventNow = options.now ?? new Date(event.timestampIso);

      if (event.kind === 'MESSAGE_STATUS') {
        results.push({
          messageId: event.messageId,
          customerPhone: event.recipientPhone,
          action: 'STATUS_RECORDED',
        });
        continue;
      }

      if (event.kind === 'HUMAN_ECHO') {
        const state = this.coexistence.pauseFromHumanEcho(
          event.customerPhone,
          event.messageId,
          eventNow,
        );
        const session = this.sessionRepo.getOrCreate(
          event.customerPhone,
          eventNow.toISOString(),
        );
        session.messages.push({
          id: event.messageId,
          role: 'HUMAN_OPERATOR',
          text: event.text,
          timestamp: eventNow.toISOString(),
        });
        session.updatedAt = eventNow.toISOString();

        results.push({
          messageId: event.messageId,
          customerPhone: event.customerPhone,
          action: 'HUMAN_ECHO_PAUSED',
          coexistenceMode: state.mode,
        });
        continue;
      }

      // Deduplicação contra retentativas de webhook da Meta
      if (this.processedInboundIds.has(event.messageId)) {
        results.push({
          messageId: event.messageId,
          customerPhone: event.customerPhone,
          action: 'DUPLICATE_IGNORED',
        });
        continue;
      }
      this.processedInboundIds.add(event.messageId);

      this.totalInboundMessages += 1;
      const startMs = performance.now();
      const nowIso = eventNow.toISOString();

      this.customerRepo.getOrCreate(event.customerPhone, event.customerName);
      const session = this.sessionRepo.getOrCreate(
        event.customerPhone,
        nowIso,
        event.customerName,
      );
      session.messages.push({
        id: event.messageId,
        role: 'CUSTOMER',
        text: event.text,
        timestamp: nowIso,
      });
      session.updatedAt = nowIso;

      await this.metaClient.markMessageAsRead(event.messageId);

      // 1. Comando explícito de Opt-out sempre respeitado
      if (isOptOutCommand(event.text)) {
        const replyText = await this.outboundFlow.handleInboundOptOut(
          event.customerPhone,
          event.messageId,
          eventNow,
        );
        this.recordLatency(startMs);
        results.push({
          messageId: event.messageId,
          customerPhone: event.customerPhone,
          action: 'OPT_OUT_CONFIRMED',
          replyText,
        });
        continue;
      }

      // 2. Controle de coexistência: se humano assumiu (HANDOFF ou ECHO), bot fica em silêncio
      const coexistenceEval = this.coexistence.shouldBotRespond(
        event.customerPhone,
        eventNow,
      );
      if (!coexistenceEval.allowed) {
        results.push({
          messageId: event.messageId,
          customerPhone: event.customerPhone,
          action: 'IGNORED_PAUSED',
          coexistenceMode: coexistenceEval.mode,
        });
        continue;
      }

      // 3. Verificação automática de gatilhos de repasse para humano
      const handoffCheck = detectHandoffTrigger(event.text, session);
      if (handoffCheck.shouldHandoff && handoffCheck.primaryReason) {
        const handoff = await this.handoffFlow.executeHandoff({
          session,
          reason: handoffCheck.primaryReason,
          secondaryReasons: handoffCheck.secondaryReasons,
          triggeredBy: handoffCheck.triggeredBy!,
          sentimentScore: handoffCheck.sentimentScore,
          summary: `Mensagem do cliente: "${event.text}"`,
          replyToMessageId: event.messageId,
          isCriticalComplaint: handoffCheck.isCriticalComplaint,
          now: eventNow,
        });
        this.recordLatency(startMs);
        results.push({
          messageId: event.messageId,
          customerPhone: event.customerPhone,
          action: 'HANDOFF_TRIGGERED',
          coexistenceMode: 'HUMAN_HANDOFF',
          replyText: handoff.customerReplyText,
          handoffRecord: handoff.handoffRecord,
        });
        continue;
      }

      // 4. Fluxo receptivo normal (pedido / dúvidas / ambiguidades / erros)
      const inboundResult = await this.inboundFlow.handleMessage({
        session,
        text: event.text,
        messageId: event.messageId,
        now: eventNow,
      });

      this.recordLatency(startMs);

      if (inboundResult.orderSubmitted) {
        this.ordersSubmitted += 1;
        this.estimatedRevenueBrl = Number(
          (this.estimatedRevenueBrl + inboundResult.orderSubmitted.totalBrl).toFixed(
            2,
          ),
        );
      }

      if (inboundResult.handoffTriggered) {
        results.push({
          messageId: event.messageId,
          customerPhone: event.customerPhone,
          action: 'HANDOFF_TRIGGERED',
          coexistenceMode: 'HUMAN_HANDOFF',
          replyText: inboundResult.replyText,
          handoffRecord: inboundResult.handoffTriggered,
        });
      } else {
        results.push({
          messageId: event.messageId,
          customerPhone: event.customerPhone,
          action: 'AI_REPLIED',
          coexistenceMode: 'AI_ACTIVE',
          replyText: inboundResult.replyText,
          orderSubmitted: inboundResult.orderSubmitted,
        });
      }
    }

    return {
      accepted: true,
      statusCode: 200,
      events: results,
    };
  }

  /**
   * Utilitário conveniente para enviar uma mensagem de cliente simulando payload oficial Meta.
   */
  async simulateInboundText(params: {
    from: string;
    text: string;
    customerName?: string;
    messageId?: string;
    now?: Date;
  }): Promise<ProcessedEventSummary> {
    const now = params.now ?? new Date();
    const messageId =
      params.messageId ??
      `wamid.sim.${normalizePhone(params.from)}.${now.getTime()}.${Math.random().toString(36).slice(2, 7)}`;

    const payload: MetaWebhookPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: this.config.meta.wabaId,
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: this.config.whatsappDisplayNumber,
                  phone_number_id: this.config.meta.phoneNumberId,
                },
                contacts: params.customerName
                  ? [
                      {
                        wa_id: params.from,
                        profile: { name: params.customerName },
                      },
                    ]
                  : undefined,
                messages: [
                  {
                    from: params.from,
                    id: messageId,
                    timestamp: String(Math.floor(now.getTime() / 1000)),
                    type: 'text',
                    text: { body: params.text },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const res = await this.processMetaWebhook(payload, { now });
    return res.events[0]!;
  }

  /**
   * Utilitário conveniente para simular eco humano do WhatsApp Business App (`smb_message_echoes`).
   */
  async simulateHumanBusinessAppEcho(params: {
    toCustomerPhone: string;
    text: string;
    messageId?: string;
    now?: Date;
  }): Promise<ProcessedEventSummary> {
    const now = params.now ?? new Date();
    const messageId =
      params.messageId ??
      `wamid.echo.${normalizePhone(params.toCustomerPhone)}.${now.getTime()}`;

    const payload: MetaWebhookPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: this.config.meta.wabaId,
          changes: [
            {
              field: 'smb_message_echoes',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: this.config.whatsappDisplayNumber,
                  phone_number_id: this.config.meta.phoneNumberId,
                },
                message_echoes: [
                  {
                    from: this.config.whatsappDisplayNumber.replace(/\D/g, '') || '5534999999999',
                    to: params.toCustomerPhone,
                    id: messageId,
                    timestamp: String(Math.floor(now.getTime() / 1000)),
                    type: 'text',
                    text: { body: params.text },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const res = await this.processMetaWebhook(payload, { now });
    return res.events[0]!;
  }

  resumeConversation(
    customerPhone: string,
    resumedBy: string,
    now: Date = new Date(),
  ) {
    return this.coexistence.resumeAI(customerPhone, resumedBy, now);
  }

  async runRecurringReminderCampaign(
    now: Date = new Date(),
  ): Promise<OutboundCampaignReport> {
    return this.outboundFlow.runRecurringReminderCampaign({ now });
  }

  async sendPromotionalCampaign(params: {
    promoTitle: string;
    promoMessage: string;
    now?: Date;
  }): Promise<OutboundCampaignReport> {
    return this.outboundFlow.sendPromotionalCampaign(params);
  }

  notifyMissingOperationalInfo(input: MissingOperationalInfoInput) {
    this.missingInfoCount += 1;
    return this.internalChannel.notifyMissingOperationalInfo(input);
  }

  sendDailySummaries(
    dateLabel: string,
    now: Date = new Date(),
  ): DailySummaryDispatchResult {
    const metrics = this.getMetricsSnapshot();
    return this.internalChannel.generateDailySummary({
      dateLabel,
      metrics,
      missingInfoCount: this.missingInfoCount,
      now,
    });
  }

  proposeSuggestion(input: ProposeSuggestionInput): SuggestionItem {
    return this.internalChannel.proposeSuggestion(input);
  }

  approveSuggestion(
    suggestionId: string,
    approver: InternalRecipient,
    now: Date = new Date(),
  ): SuggestionItem {
    return this.internalChannel.approveSuggestion(suggestionId, approver, now);
  }

  rejectSuggestion(
    suggestionId: string,
    rejector: InternalRecipient,
    reason?: string,
    now: Date = new Date(),
  ): SuggestionItem {
    return this.internalChannel.rejectSuggestion(
      suggestionId,
      rejector,
      reason,
      now,
    );
  }

  getMetricsSnapshot(): AgentMetricsSnapshot {
    const sessions = this.sessionRepo.listAll();
    const totalCustomerConversations = sessions.length;
    const handoffs = this.handoffRepo.listAll();
    const handoffPhones = new Set(handoffs.map((h) => h.customerPhone));
    const pausedByEchoPhones = new Set(
      this.coexistence
        .listPausedStates()
        .filter((s) => s.mode === 'HUMAN_ECHO_PAUSED')
        .map((s) => s.customerPhone),
    );

    const aiResolvedConversations = sessions.filter(
      (s) =>
        !handoffPhones.has(s.customerPhone) &&
        !pausedByEchoPhones.has(s.customerPhone),
    ).length;

    const outboundStats = this.outboundFlow.getStats();

    return {
      totalInboundMessages: this.totalInboundMessages,
      totalCustomerConversations,
      ordersSubmitted: this.ordersSubmitted,
      estimatedRevenueBrl: this.estimatedRevenueBrl,
      averageTicketBrl:
        this.ordersSubmitted > 0
          ? Number((this.estimatedRevenueBrl / this.ordersSubmitted).toFixed(2))
          : 0,
      aiResolvedConversations,
      handoffCount: handoffs.length,
      handoffsByReason: this.handoffRepo.countByReason(),
      echoPausesCount: this.coexistence.getEchoPausesCount(),
      outboundSentCount: outboundStats.sentCount,
      outboundBlockedCount: outboundStats.blockedCount,
      optOutCount: outboundStats.optOutCount,
      averageResponseTimeMs:
        this.responseCount > 0
          ? Number((this.totalResponseTimeMs / this.responseCount).toFixed(2))
          : 0,
    };
  }

  private recordLatency(startMs: number): void {
    this.totalResponseTimeMs += performance.now() - startMs;
    this.responseCount += 1;
  }
}
