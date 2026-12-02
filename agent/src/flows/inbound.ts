import { randomUUID } from 'node:crypto';
import {
  calculateHalfAndHalfPrice,
  type BeverageOption,
  type CatalogConfig,
  type PizzaAddonOption,
  type PizzaFlavor,
  type StuffedCrustOption,
} from '../config/catalog.js';
import type { RestaurantConfig } from '../config/restaurant.js';
import {
  YunesAdapterError,
  submitOrderWithRetry,
  type YunesAdapter,
  type YunesOrderItem,
  type YunesPickupOrderPayload,
} from '../adapters/yunes/index.js';
import { normalizeTextForMatching } from '../domain/phone.js';
import {
  InMemoryCustomerRepository,
  InMemoryGovernanceRepository,
} from '../domain/repositories.js';
import type {
  ConversationSession,
  DraftBeverageItem,
  DraftPizzaItem,
  HandoffReason,
  HandoffRecord,
} from '../domain/types.js';
import type { MetaWhatsAppClient } from '../meta/client.js';
import { HandoffFlow } from './handoff.js';
import type { InternalChannelFlow } from './internal.js';
import { getZonedDateInfo } from './outbound.js';

export interface InboundProcessResult {
  replyText: string;
  orderSubmitted?: {
    yunesOrderId: string;
    pickupCode: string;
    totalBrl: number;
  };
  handoffTriggered?: HandoffRecord;
}

interface TimeExtractionResult {
  found: boolean;
  multipleConflictingTimes?: string[];
  rawTimeStr?: string;
  isRelativeMinutes?: number;
  invalidFormatStr?: string;
}

interface PickupTimeValidation {
  valid: boolean;
  normalizedTime?: string;
  reason?: 'CLOSED_DAY' | 'INVALID_FORMAT' | 'OUTSIDE_HOURS' | 'TOO_SOON';
  message?: string;
  suggestedSlots: string[];
}

function formatBrl(value: number): string {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildWholeWordRegex(alias: string): RegExp {
  const escaped = escapeRegex(normalizeTextForMatching(alias));
  return new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'g');
}

function formatPizzaItemLine(item: DraftPizzaItem): string {
  const flavorLabel =
    item.flavors.length === 2
      ? `Meio ${item.flavors[0]!.name} / Meio ${item.flavors[1]!.name}`
      : item.flavors[0]!.name;
  const parts = [`${item.quantity}x Pizza Grande (${flavorLabel})`];
  if (item.crust) {
    parts.push(`c/ ${item.crust.name}`);
  }
  if (item.addons.length > 0) {
    parts.push(`+ ${item.addons.map((a) => a.name).join(', ')}`);
  }
  if (item.notes) {
    parts.push(`[Obs: ${item.notes}]`);
  }
  return `${parts.join(' ')} — ${formatBrl(item.unitPriceBrl * item.quantity)}`;
}

export class InboundFlow {
  private readonly config: RestaurantConfig;
  private readonly catalog: CatalogConfig;
  private readonly yunesAdapter: YunesAdapter;
  private readonly customerRepo: InMemoryCustomerRepository;
  private readonly governanceRepo: InMemoryGovernanceRepository;
  private readonly metaClient: MetaWhatsAppClient;
  private readonly handoffFlow: HandoffFlow;
  private readonly internalChannel: InternalChannelFlow;

  constructor(params: {
    config: RestaurantConfig;
    catalog: CatalogConfig;
    yunesAdapter: YunesAdapter;
    customerRepo: InMemoryCustomerRepository;
    governanceRepo: InMemoryGovernanceRepository;
    metaClient: MetaWhatsAppClient;
    handoffFlow: HandoffFlow;
    internalChannel: InternalChannelFlow;
  }) {
    this.config = params.config;
    this.catalog = params.catalog;
    this.yunesAdapter = params.yunesAdapter;
    this.customerRepo = params.customerRepo;
    this.governanceRepo = params.governanceRepo;
    this.metaClient = params.metaClient;
    this.handoffFlow = params.handoffFlow;
    this.internalChannel = params.internalChannel;
  }

  async handleMessage(params: {
    session: ConversationSession;
    text: string;
    messageId: string;
    now: Date;
  }): Promise<InboundProcessResult> {
    const { session, text, messageId, now } = params;
    const normalized = normalizeTextForMatching(text);

    // 1. Consulta de status de pedido existente (ex.: MT-0001)
    const pickupCodeMatch = text.match(/\bMT-\d{4}\b/i);
    if (
      pickupCodeMatch &&
      /\b(status|como esta|pronto|andamento|pedido)\b/.test(normalized)
    ) {
      return this.handleOrderStatusInquiry(
        session,
        pickupCodeMatch[0].toUpperCase(),
        messageId,
        now,
      );
    }

    // 2. Se aguardando confirmação final do pedido
    if (session.stage === 'AWAITING_CONFIRMATION') {
      const confirmResult = await this.handleConfirmationStage(
        session,
        text,
        normalized,
        messageId,
        now,
      );
      if (confirmResult) {
        return confirmResult;
      }
    }

    // 3. Regra crítica: NÃO fazem delivery — SOMENTE retirada no balcão
    if (this.isDeliveryInquiry(normalized)) {
      const reply = this.buildDeliveryRefusalReply(session, normalized);
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // 4. Regra crítica: Pagamento SOMENTE na maquininha Stone na retirada
    if (this.isOnlinePaymentInquiry(normalized)) {
      const reply = this.buildStoneOnlyReply();
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // 5. Pergunta sobre o rodízio no salão
    if (/\brodizio\b/.test(normalized) && !/\bpizza grande\b/.test(normalized)) {
      const approvedFaq = this.governanceRepo.getApprovedFaq('rodizio');
      const reply =
        approvedFaq ??
        `${this.config.dineInRodizioSummary}\n\nSe quiser pedir pizza grande para *retirada no balcão*, é só me mandar os sabores e o horário de retirada!`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // 6. Resolução de esclarecimento pendente (pedido ambíguo)
    if (session.stage === 'CLARIFYING' && session.pendingClarification) {
      const clarified = await this.handlePendingClarification(
        session,
        text,
        normalized,
        messageId,
        now,
      );
      if (clarified) {
        return clarified;
      }
    }

    // 7. Aguardando apenas o horário de retirada
    if (session.stage === 'AWAITING_PICKUP_TIME') {
      const timeExtraction = this.extractPickupTime(normalized);
      if (timeExtraction.found && !this.hasOrderItemsInText(normalized)) {
        return this.applyExtractedPickupTime(
          session,
          timeExtraction,
          messageId,
          now,
        );
      }
    }

    // 8. Saudação simples / apresentação do cardápio sob demanda
    const isMenuRequest =
      /\b(cardapio|menu|sabores|opcoes|valores|precos|tabela|quais pizzas|quanto custa)\b/.test(
        normalized,
      );
    const isSimpleGreeting =
      /^(oi|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|td bem|alo)[!?. ]*$/.test(
        normalized,
      );

    if (isMenuRequest && !this.hasExplicitOrderVerb(normalized)) {
      const reply = this.buildMenuReply();
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    if (isSimpleGreeting) {
      const greeting = session.customerName
        ? `Olá, ${session.customerName}!`
        : 'Olá!';
      const reply =
        `${greeting} Bem-vindo(a) ao atendimento do *${this.config.brandName}* (Uberlândia - MG).\n` +
        `Por aqui fazemos pedidos de *pizza grande para retirada no balcão* (pagamento na maquininha Stone na retirada).\n\n` +
        `Quer ver o *cardápio* ou já me mandar os sabores e o horário de retirada?`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // 9. Validações explícitas de erro antes de montar itens
    const contradiction = this.detectContradiction(normalized);
    if (contradiction) {
      session.stage = 'CLARIFYING';
      session.pendingClarification = {
        type: 'CONTRADICTORY_NOTES',
        pendingNotesConflict: contradiction.options,
        candidateRawText: normalized,
        promptAsked: contradiction.question,
      };
      await this.sendReply(session, contradiction.question, messageId, now);
      return { replyText: contradiction.question };
    }

    const timeExtraction = this.extractPickupTime(normalized);
    if (timeExtraction.multipleConflictingTimes) {
      const reply =
        `Você mencionou mais de um horário (${timeExtraction.multipleConflictingTimes.join(' ou ')}). ` +
        `Qual horário exato você prefere para retirar seu pedido no balcão?`;
      session.stage = 'CLARIFYING';
      session.pendingClarification = {
        type: 'CONTRADICTORY_NOTES',
        pendingNotesConflict: timeExtraction.multipleConflictingTimes,
        candidateRawText: normalized,
        promptAsked: reply,
      };
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // Quantidades inválidas (0, negativa ou absurda)
    const invalidQuantityError = this.detectInvalidQuantity(normalized);
    if (invalidQuantityError) {
      if (invalidQuantityError.escalateOutOfMenu) {
        return this.escalateOutOfMenu(
          session,
          `Quantidade acima do limite padrão WhatsApp (${invalidQuantityError.quantityFound}): "${text}"`,
          messageId,
          now,
        );
      }
      await this.sendReply(session, invalidQuantityError.message, messageId, now);
      return { replyText: invalidQuantityError.message };
    }

    // Tamanho não suportado (broto, pequena, média, gigante)
    const unsupportedSize = this.detectUnsupportedSize(normalized);
    if (unsupportedSize) {
      const reply =
        `No momento trabalhamos apenas com *Pizza Grande (${this.catalogSizeText()})* para retirada no balcão — ` +
        `não temos tamanho ${unsupportedSize}. Gostaria de pedir uma Pizza Grande?`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // Pedido vago "a mesma de sempre"
    if (
      /\b(a mesma|o mesmo|pedido) de sempre\b|\bigual (a |da )?(ultima|anterior)\b/.test(
        normalized,
      ) &&
      !this.hasConcreteCatalogItem(normalized)
    ) {
      return this.handleRepeatLastOrderAmbiguity(session, messageId, now);
    }

    // 10. Parsing de itens do pedido (pizzas, meio-a-meio, bordas, adicionais, bebidas, observações)
    const parseResult = this.parseOrderRequest(normalized);

    if (parseResult.ambiguousSplit) {
      const { flavors, crust, addons, notes } = parseResult.ambiguousSplit;
      const flavorNames = flavors.map((f) => f.name).join(' e ');
      const question =
        flavors.length === 2
          ? `Para deixar tudo certinho: você gostaria de *1 pizza grande meio-a-meio* (metade ${flavors[0]!.name} e metade ${flavors[1]!.name}) ou *2 pizzas grandes inteiras* (1 de ${flavors[0]!.name} e 1 de ${flavors[1]!.name})?`
          : `Você mencionou ${flavors.length} sabores (${flavorNames}). No formato grande montamos até 2 sabores meio-a-meio por pizza. Gostaria de pizzas inteiras ou quais 2 sabores deseja combinar meio-a-meio?`;

      if (timeExtraction.found && !timeExtraction.invalidFormatStr) {
        const preTime = this.validatePickupTime(timeExtraction, now);
        if (preTime.valid && preTime.normalizedTime) {
          session.draftOrder.pickupTime = preTime.normalizedTime;
          session.draftOrder.pickupDate = getZonedDateInfo(
            now,
            this.config.timezone,
          ).dateStr;
        }
      }

      session.stage = 'CLARIFYING';
      session.pendingClarification = {
        type: 'FLAVOR_SPLIT',
        candidateFlavors: flavors,
        candidateCrust: crust,
        candidateAddons: addons,
        candidateNotes: notes,
        promptAsked: question,
      };
      await this.sendReply(session, question, messageId, now);
      return { replyText: question };
    }

    if (parseResult.ambiguousBeverage) {
      const fam = parseResult.ambiguousBeverage;
      const question =
        fam === 'COCA'
          ? 'Você prefere *Coca-Cola 2L* (R$ 15,00), *Coca-Cola Zero 2L* (R$ 15,00) ou *Coca-Cola Lata 350ml* (R$ 7,00)?'
          : 'Você prefere *Guaraná Antarctica 2L* (R$ 13,00) ou *Guaraná Lata 350ml* (R$ 6,50)?';
      session.stage = 'CLARIFYING';
      session.pendingClarification = {
        type: 'BEVERAGE_VARIANT',
        beverageFamily: fam,
        promptAsked: question,
      };
      await this.sendReply(session, question, messageId, now);
      return { replyText: question };
    }

    if (parseResult.unknownItemText) {
      session.outOfMenuAttempts += 1;
      this.internalChannel.notifyMissingOperationalInfo({
        category: 'MENU_ITEM',
        detail: `Cliente solicitou item não encontrado no cardápio padrão: "${parseResult.unknownItemText}"`,
        customerQuery: text,
        suggestedFieldMarker: '[PREENCHER: confirmar se item existe no Yunes ou manter fora do cardápio]',
        now,
      });

      if (session.outOfMenuAttempts >= 2) {
        return this.escalateOutOfMenu(
          session,
          `Cliente insistiu em item fora do cardápio após orientação: "${text}"`,
          messageId,
          now,
        );
      }

      const flavorList = this.catalog.flavors
        .filter((f) => f.available)
        .slice(0, 8)
        .map((f) => `• ${f.name} (${formatBrl(f.priceLargeBrl)})`)
        .join('\n');

      const reply =
        `Desculpe, não temos *${parseResult.unknownItemText}* no nosso cardápio de retirada no balcão.\n\n` +
        `Nossos principais sabores de *Pizza Grande* disponíveis hoje são:\n${flavorList}\n\n` +
        `Qual desses sabores você gostaria de pedir? (Se precisar de algo especial fora do cardápio, me avise que chamo um atendente.)`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // Adiciona itens válidos ao rascunho
    if (parseResult.pizzas.length > 0 || parseResult.beverages.length > 0) {
      session.draftOrder.pizzas.push(...parseResult.pizzas);
      session.draftOrder.beverages.push(...parseResult.beverages);
      session.stage = 'COLLECTING_ORDER';
    }

    // Valida horário de retirada se veio na mesma mensagem
    if (timeExtraction.found) {
      const validation = this.validatePickupTime(timeExtraction, now);
      if (!validation.valid) {
        const reply = validation.message!;
        await this.sendReply(session, reply, messageId, now);
        return { replyText: reply };
      }
      session.draftOrder.pickupTime = validation.normalizedTime;
      session.draftOrder.pickupDate = getZonedDateInfo(
        now,
        this.config.timezone,
      ).dateStr;
    }

    // Se tem itens no pedido, avança para horário ou resumo + confirmação
    if (
      session.draftOrder.pizzas.length > 0 ||
      session.draftOrder.beverages.length > 0
    ) {
      return this.advanceOrderDraft(session, messageId, now);
    }

    if (isMenuRequest) {
      const reply = this.buildMenuReply();
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // Fallback educado quando não identificamos intenção clara
    const fallback =
      `Não consegui identificar os itens do seu pedido com clareza. ` +
      `Você pode me dizer o sabor da *Pizza Grande* (inteira ou meio-a-meio), bebidas e o horário de retirada no balcão, ou pedir o *cardápio*?`;
    await this.sendReply(session, fallback, messageId, now);
    return { replyText: fallback };
  }

  private catalogSizeText(): string {
    return `${this.catalog.pizzaSizeLabel} — ${this.catalog.pizzaSlicesLabel}`;
  }

  private async advanceOrderDraft(
    session: ConversationSession,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult> {
    if (!session.draftOrder.pickupTime) {
      session.stage = 'AWAITING_PICKUP_TIME';
      const slots = this.computeAvailablePickupSlots(now);
      const slotsText =
        slots.length > 0
          ? `Horários disponíveis hoje: ${slots.slice(0, 4).join(', ')}.`
          : 'Consulte nossos horários de funcionamento.';
      const reply =
        `Anotei seus itens! Para qual horário você gostaria de agendar a *retirada no balcão*? (${slotsText})`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    session.stage = 'AWAITING_CONFIRMATION';
    const summaryReply = this.buildOrderSummaryReply(session);
    await this.sendReply(session, summaryReply, messageId, now);
    return { replyText: summaryReply };
  }

  private async handleConfirmationStage(
    session: ConversationSession,
    _rawText: string,
    normalized: string,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult | null> {
    if (this.isOnlinePaymentInquiry(normalized)) {
      const reply =
        `${this.buildStoneOnlyReply()}\n\n` +
        `Estando tudo certo com o pagamento na maquininha Stone na retirada, posso confirmar seu pedido? (Responda *Sim* para confirmar)`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    if (this.isDeliveryInquiry(normalized)) {
      const reply =
        `Lembrando que não fazemos delivery — este pedido é para *retirada no balcão* às ${session.draftOrder.pickupTime}. ` +
        `Deseja confirmar a retirada no balcão? (Responda *Sim* para confirmar ou *Cancelar* para desistir)`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    const isConfirm =
      /^(sim|s|ok|confirmo|confirmado|pode confirmar|pode mandar|manda|manda ver|fechado|isso|isso mesmo|beleza|perfeito|bora|pode fechar|ta certo|tudo certo|combinado)[!., ]*$/.test(
        normalized,
      ) || /\bpode confirmar\b|\bconfirmar pedido\b/.test(normalized);

    if (isConfirm) {
      return this.submitConfirmedOrder(session, messageId, now);
    }

    const isCancel =
      /^(nao|n|cancela|cancelar|desisto|desistir|deixa pra la)[!., ]*$/.test(
        normalized,
      );

    if (isCancel) {
      session.draftOrder.pizzas = [];
      session.draftOrder.beverages = [];
      session.draftOrder.pickupTime = undefined;
      session.stage = 'IDLE';
      const reply =
        'Tudo bem, cancelei este rascunho de pedido. Se quiser montar outro pedido para retirada no balcão, é só me chamar!';
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    // Se o cliente está alterando horário ou adicionando item na etapa de confirmação
    if (/\b(mudar|trocar|alterar)\b.*\bhorario\b/.test(normalized)) {
      const timeExtraction = this.extractPickupTime(normalized);
      if (timeExtraction.found) {
        return this.applyExtractedPickupTime(session, timeExtraction, messageId, now);
      }
    }

    // Permite continuar parseando se mandou mais itens (ex.: "coloca uma coca 2l também")
    if (this.hasConcreteCatalogItem(normalized)) {
      return null;
    }

    // Caso resposta genérica na etapa de confirmação sem confirmar
    const reply =
      `Não entendi se você quer confirmar o pedido acima. ` +
      `Por favor, responda *Sim* para enviar à cozinha, ou me diga o que deseja alterar (ou *Cancelar*).`;
    await this.sendReply(session, reply, messageId, now);
    return { replyText: reply };
  }

  private async submitConfirmedOrder(
    session: ConversationSession,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult> {
    const items: YunesOrderItem[] = [];
    let totalBrl = 0;

    for (const pizza of session.draftOrder.pizzas) {
      const itemTotal = Number((pizza.unitPriceBrl * pizza.quantity).toFixed(2));
      totalBrl += itemTotal;
      items.push({
        kind: 'PIZZA',
        quantity: pizza.quantity,
        size: 'GRANDE',
        flavors: pizza.flavors,
        crust: pizza.crust
          ? {
              id: pizza.crust.id,
              name: pizza.crust.name,
              unitPriceBrl: pizza.crust.priceBrl,
            }
          : undefined,
        addons: pizza.addons.map((a) => ({
          id: a.id,
          name: a.name,
          unitPriceBrl: a.priceBrl,
        })),
        notes: pizza.notes,
        unitPriceBrl: pizza.unitPriceBrl,
        totalPriceBrl: itemTotal,
      });
    }

    for (const bev of session.draftOrder.beverages) {
      const itemTotal = Number((bev.unitPriceBrl * bev.quantity).toFixed(2));
      totalBrl += itemTotal;
      items.push({
        kind: 'BEVERAGE',
        quantity: bev.quantity,
        beverage: {
          id: bev.beverageId,
          name: bev.name,
        },
        unitPriceBrl: bev.unitPriceBrl,
        totalPriceBrl: itemTotal,
      });
    }

    totalBrl = Number(totalBrl.toFixed(2));
    const localInfo = getZonedDateInfo(now, this.config.timezone);

    const payload: YunesPickupOrderPayload = {
      clientOrderId: session.draftOrder.clientOrderId,
      storeCode: this.config.yunes.storeCode,
      origin: 'WHATSAPP_AI',
      fulfillmentType: 'COUNTER_PICKUP',
      paymentMethod: 'STONE_ON_PICKUP',
      paymentStatus: 'PENDING_ON_PICKUP',
      stoneTerminalLabel: this.config.yunes.stoneTerminalLabel,
      customer: {
        phone: session.customerPhone,
        name: session.customerName,
      },
      pickupDate: session.draftOrder.pickupDate ?? localInfo.dateStr,
      pickupTime: session.draftOrder.pickupTime!,
      items,
      subtotalBrl: totalBrl,
      totalBrl,
      generalNotes: session.draftOrder.generalNotes,
      createdAt: now.toISOString(),
    };

    try {
      const { receipt } = await submitOrderWithRetry(
        this.yunesAdapter,
        payload,
        this.config.yunes.maxRetries,
        0,
      );

      session.stage = 'COMPLETED';
      session.lastOrderId = receipt.yunesOrderId;
      session.lastPickupCode = receipt.pickupCode;

      const summaryText = [
        ...session.draftOrder.pizzas.map(formatPizzaItemLine),
        ...session.draftOrder.beverages.map(
          (b) => `${b.quantity}x ${b.name} — ${formatBrl(b.unitPriceBrl * b.quantity)}`,
        ),
      ].join('; ');

      this.customerRepo.recordCompletedOrder(session.customerPhone, {
        yunesOrderId: receipt.yunesOrderId,
        pickupCode: receipt.pickupCode,
        totalBrl,
        createdAt: now.toISOString(),
        summary: summaryText,
        customerName: session.customerName,
      });

      const reply =
        `Pedido confirmado com sucesso! 🍕\n\n` +
        `*Código de retirada:* ${receipt.pickupCode}\n` +
        `*Horário de retirada no balcão:* ${payload.pickupTime}\n` +
        `*Total:* ${formatBrl(totalBrl)}\n` +
        `*Pagamento:* Somente na maquininha Stone na retirada.\n` +
        `*Endereço:* ${this.config.address}\n\n` +
        `Obrigado por pedir no *${this.config.brandName}*!`;

      await this.sendReply(session, reply, messageId, now);
      return {
        replyText: reply,
        orderSubmitted: {
          yunesOrderId: receipt.yunesOrderId,
          pickupCode: receipt.pickupCode,
          totalBrl,
        },
      };
    } catch (error) {
      const errCode =
        error instanceof YunesAdapterError ? error.code : 'YUNES_UNAVAILABLE';
      const errMsg =
        error instanceof Error ? error.message : 'Erro desconhecido no Yunes';

      this.internalChannel.notifyYunesFailure({
        customerPhone: session.customerPhone,
        clientOrderId: payload.clientOrderId,
        errorCode: errCode,
        errorMessage: errMsg,
        attempts: this.config.yunes.maxRetries + 1,
        now,
      });

      const handoff = await this.handoffFlow.executeHandoff({
        session,
        reason: 'ORDER_ISSUE',
        triggeredBy: 'YUNES_FAILURE',
        summary: `Falha no envio automático para Yunes (${errCode}: ${errMsg}). Cliente confirmou pedido de ${formatBrl(totalBrl)} para retirada às ${payload.pickupTime}.`,
        replyToMessageId: messageId,
        now,
      });

      return {
        replyText: handoff.customerReplyText,
        handoffTriggered: handoff.handoffRecord,
      };
    }
  }

  private async handlePendingClarification(
    session: ConversationSession,
    _rawText: string,
    normalized: string,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult | null> {
    const pending = session.pendingClarification!;

    if (pending.type === 'FLAVOR_SPLIT' && pending.candidateFlavors) {
      const timeExtraction = this.extractPickupTime(normalized);
      const flavors = pending.candidateFlavors;

      const choseHalf =
        /\b(meio|meia|metade|1\/2|meio a meio|junta|juntas|uma so|1 pizza|uma pizza)\b/.test(
          normalized,
        );
      const choseMultiple =
        /\b(2 pizzas|duas|inteiras|separadas|uma de cada|cada uma|duas inteiras)\b/.test(
          normalized,
        );

      if (flavors.length === 2 && choseHalf && !choseMultiple) {
        const unitPrice = this.computePizzaUnitPrice(
          flavors[0]!,
          flavors[1]!,
          pending.candidateCrust,
          pending.candidateAddons ?? [],
        );
        session.draftOrder.pizzas.push({
          id: `item-${randomUUID().slice(0, 8)}`,
          quantity: 1,
          flavors: [
            { id: flavors[0]!.id, name: flavors[0]!.name, fraction: 0.5 },
            { id: flavors[1]!.id, name: flavors[1]!.name, fraction: 0.5 },
          ],
          crust: pending.candidateCrust
            ? {
                id: pending.candidateCrust.id,
                name: pending.candidateCrust.name,
                priceBrl: pending.candidateCrust.priceBrl,
              }
            : undefined,
          addons: (pending.candidateAddons ?? []).map((a) => ({
            id: a.id,
            name: a.name,
            priceBrl: a.priceBrl,
          })),
          notes: pending.candidateNotes,
          unitPriceBrl: unitPrice,
        });
        session.pendingClarification = undefined;

        if (timeExtraction.found) {
          const timeVal = this.validatePickupTime(timeExtraction, now);
          if (!timeVal.valid) {
            await this.sendReply(session, timeVal.message!, messageId, now);
            return { replyText: timeVal.message! };
          }
          session.draftOrder.pickupTime = timeVal.normalizedTime;
          session.draftOrder.pickupDate = getZonedDateInfo(
            now,
            this.config.timezone,
          ).dateStr;
        }
        return this.advanceOrderDraft(session, messageId, now);
      }

      if (choseMultiple && !choseHalf) {
        for (const flavor of flavors) {
          const unitPrice = this.computePizzaUnitPrice(
            flavor,
            undefined,
            pending.candidateCrust,
            pending.candidateAddons ?? [],
          );
          session.draftOrder.pizzas.push({
            id: `item-${randomUUID().slice(0, 8)}`,
            quantity: 1,
            flavors: [{ id: flavor.id, name: flavor.name, fraction: 1 }],
            crust: pending.candidateCrust
              ? {
                  id: pending.candidateCrust.id,
                  name: pending.candidateCrust.name,
                  priceBrl: pending.candidateCrust.priceBrl,
                }
              : undefined,
            addons: (pending.candidateAddons ?? []).map((a) => ({
              id: a.id,
              name: a.name,
              priceBrl: a.priceBrl,
            })),
            notes: pending.candidateNotes,
            unitPriceBrl: unitPrice,
          });
        }
        session.pendingClarification = undefined;

        if (timeExtraction.found) {
          const timeVal = this.validatePickupTime(timeExtraction, now);
          if (!timeVal.valid) {
            await this.sendReply(session, timeVal.message!, messageId, now);
            return { replyText: timeVal.message! };
          }
          session.draftOrder.pickupTime = timeVal.normalizedTime;
          session.draftOrder.pickupDate = getZonedDateInfo(
            now,
            this.config.timezone,
          ).dateStr;
        }
        return this.advanceOrderDraft(session, messageId, now);
      }

      // Se ainda não respondeu de forma clara, repete pergunta objetiva
      const retryQuestion =
        `Só para não errar seu pedido: você quer *1 pizza grande meio-a-meio* ou *2 pizzas grandes inteiras*?`;
      await this.sendReply(session, retryQuestion, messageId, now);
      return { replyText: retryQuestion };
    }

    if (pending.type === 'BEVERAGE_VARIANT') {
      const matchedBev = this.matchBeverages(normalized);
      if (matchedBev.length > 0) {
        for (const b of matchedBev) {
          session.draftOrder.beverages.push(b);
        }
        session.pendingClarification = undefined;
        return this.advanceOrderDraft(session, messageId, now);
      }
      if (pending.beverageFamily === 'COCA') {
        if (/\blata\b|\b350\b/.test(normalized)) {
          const bev = this.catalog.beverages.find((b) => b.id === 'bev_coca_lata')!;
          session.draftOrder.beverages.push(this.toDraftBeverage(bev, 1));
          session.pendingClarification = undefined;
          return this.advanceOrderDraft(session, messageId, now);
        }
        if (/\bzero\b/.test(normalized)) {
          const bev = this.catalog.beverages.find(
            (b) => b.id === 'bev_coca_zero_2l',
          )!;
          session.draftOrder.beverages.push(this.toDraftBeverage(bev, 1));
          session.pendingClarification = undefined;
          return this.advanceOrderDraft(session, messageId, now);
        }
        if (/\b2l\b|\b2 litros\b|\bnormal\b|\btradicional\b|\bgarrafa\b/.test(normalized)) {
          const bev = this.catalog.beverages.find((b) => b.id === 'bev_coca_2l')!;
          session.draftOrder.beverages.push(this.toDraftBeverage(bev, 1));
          session.pendingClarification = undefined;
          return this.advanceOrderDraft(session, messageId, now);
        }
      } else if (pending.beverageFamily === 'GUARANA') {
        if (/\blata\b|\b350\b/.test(normalized)) {
          const bev = this.catalog.beverages.find(
            (b) => b.id === 'bev_guarana_lata',
          )!;
          session.draftOrder.beverages.push(this.toDraftBeverage(bev, 1));
          session.pendingClarification = undefined;
          return this.advanceOrderDraft(session, messageId, now);
        }
        if (/\b2l\b|\b2 litros\b|\bgarrafa\b/.test(normalized)) {
          const bev = this.catalog.beverages.find(
            (b) => b.id === 'bev_guarana_2l',
          )!;
          session.draftOrder.beverages.push(this.toDraftBeverage(bev, 1));
          session.pendingClarification = undefined;
          return this.advanceOrderDraft(session, messageId, now);
        }
      }
      await this.sendReply(session, pending.promptAsked, messageId, now);
      return { replyText: pending.promptAsked };
    }

    if (pending.type === 'CONTRADICTORY_NOTES') {
      const savedRaw = pending.candidateRawText;
      session.pendingClarification = undefined;
      session.stage =
        session.draftOrder.pizzas.length > 0 ? 'COLLECTING_ORDER' : 'IDLE';

      if (savedRaw && !this.hasConcreteCatalogItem(normalized)) {
        let cleaned = savedRaw;
        if (/\bsem cebola\b/.test(normalized)) {
          cleaned = cleaned.replace(
            /\b(?:mas\s+)?(?:com\s+)?(?:bastante|muita|extra)?\s*cebola(?:\s+normal|\s+extra)?\b/g,
            ' ',
          );
          if (!/\bsem cebola\b/.test(cleaned)) {
            cleaned = `${cleaned} sem cebola`;
          }
        } else if (/\bcom cebola\b/.test(normalized)) {
          cleaned = cleaned.replace(/\bsem cebola\b/g, ' ');
        }

        if (/\bsem borda\b/.test(normalized)) {
          cleaned = cleaned.replace(
            /\bborda\s+(?:recheada\s+)?(?:de\s+)?(catupiry|cheddar|cream cheese|chocolate)\b/g,
            ' ',
          );
        } else if (/\bcom borda\b|\bborda\b/.test(normalized)) {
          cleaned = cleaned.replace(/\bsem borda\b/g, ' ');
        }

        const chosenTime = this.extractPickupTime(normalized);
        if (chosenTime.found && chosenTime.rawTimeStr) {
          cleaned = cleaned
            .replace(/\b\d{1,2}[:h]\d{2}\b/g, ' ')
            .replace(/\b\d{1,2}h\b/g, ' ');
          cleaned = `${cleaned} para retirar as ${chosenTime.rawTimeStr}`;
        }

        cleaned = cleaned.replace(/\s+/g, ' ').trim();
        if (!this.detectContradiction(cleaned)) {
          return this.handleMessage({
            session,
            text: cleaned,
            messageId,
            now,
          });
        }
      }

      // Se foi conflito de horário e agora trouxe um horário único, aplica
      const timeExtraction = this.extractPickupTime(normalized);
      if (
        timeExtraction.found &&
        !timeExtraction.multipleConflictingTimes &&
        !this.hasConcreteCatalogItem(normalized)
      ) {
        return this.applyExtractedPickupTime(session, timeExtraction, messageId, now);
      }

      // Se já tinha itens ou veio frase limpa agora, deixa o fluxo principal processar
      return null;
    }

    if (pending.type === 'REPEAT_LAST_ORDER') {
      session.pendingClarification = undefined;
      session.stage = 'IDLE';
      if (this.hasConcreteCatalogItem(normalized)) {
        return null;
      }
      const reply =
        `Perfeito! Me diga quais sabores de *Pizza Grande* (e bebidas, se quiser) você deseja hoje e o horário de retirada no balcão.`;
      await this.sendReply(session, reply, messageId, now);
      return { replyText: reply };
    }

    return null;
  }

  private async handleRepeatLastOrderAmbiguity(
    session: ConversationSession,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult> {
    const customer = this.customerRepo.get(session.customerPhone);
    const lastOrder = customer?.orderHistory[customer.orderHistory.length - 1];

    const question = lastOrder
      ? `Encontrei seu último pedido registrado (${lastOrder.summary}). Como não quero confirmar nada errado, por favor me confirme quais sabores você quer hoje e o horário de retirada no balcão!`
      : `Para não errar seu pedido, você pode me dizer certinho qual sabor de *Pizza Grande* você gostaria hoje (e o horário de retirada no balcão)?`;

    session.stage = 'CLARIFYING';
    session.pendingClarification = {
      type: 'REPEAT_LAST_ORDER',
      promptAsked: question,
    };
    await this.sendReply(session, question, messageId, now);
    return { replyText: question };
  }

  private async applyExtractedPickupTime(
    session: ConversationSession,
    timeExtraction: TimeExtractionResult,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult> {
    const validation = this.validatePickupTime(timeExtraction, now);
    if (!validation.valid) {
      await this.sendReply(session, validation.message!, messageId, now);
      return { replyText: validation.message! };
    }

    session.draftOrder.pickupTime = validation.normalizedTime;
    session.draftOrder.pickupDate = getZonedDateInfo(
      now,
      this.config.timezone,
    ).dateStr;

    return this.advanceOrderDraft(session, messageId, now);
  }

  private async handleOrderStatusInquiry(
    session: ConversationSession,
    pickupCode: string,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult> {
    const status = await this.yunesAdapter.getOrderStatus(pickupCode);
    const reply = status
      ? `Seu pedido *${status.pickupCode}* está com status *${status.status}* (retirada prevista para ${status.pickupTime}, total ${formatBrl(status.totalBrl)} — pagamento na maquininha Stone na retirada).`
      : `Não encontrei o código *${pickupCode}* no sistema. Se quiser, posso transferir para um atendente verificar para você!`;

    await this.sendReply(session, reply, messageId, now);
    return { replyText: reply };
  }

  private async escalateOutOfMenu(
    session: ConversationSession,
    summary: string,
    messageId: string,
    now: Date,
  ): Promise<InboundProcessResult> {
    const handoff = await this.handoffFlow.executeHandoff({
      session,
      reason: 'OUT_OF_MENU',
      triggeredBy: 'RULE_OUT_OF_MENU',
      summary,
      replyToMessageId: messageId,
      now,
    });
    return {
      replyText: handoff.customerReplyText,
      handoffTriggered: handoff.handoffRecord,
    };
  }

  private isDeliveryInquiry(normalized: string): boolean {
    return /\b(delivery|entregam|entrega|entregar|motoboy|manda (aqui|em casa)|receber em casa|levar em casa|taxa de entrega|frete)\b/.test(
      normalized,
    );
  }

  private isOnlinePaymentInquiry(normalized: string): boolean {
    return /\b(pix|link de pagamento|pagar online|pagamento online|pagar pelo app|pagar no app|picpay|mercado pago|transferencia|pagar adiantado)\b/.test(
      normalized,
    );
  }

  private buildDeliveryRefusalReply(
    session: ConversationSession,
    normalized: string,
  ): string {
    const alsoMentionedOrder = this.hasConcreteCatalogItem(normalized);
    const orderNote = alsoMentionedOrder
      ? ' Posso montar esse pedido para você retirar no balcão?'
      : ' Se quiser, posso já montar seu pedido e agendar o horário de retirada!';

    return (
      `No momento *não fazemos delivery/entrega* — atendemos *somente com retirada no balcão* aqui no Minas Tchê.\n` +
      `Endereço: ${this.config.address}\n` +
      `Pagamento: somente na maquininha Stone na hora da retirada.\n\n` +
      `${orderNote.trim()}${session.draftOrder.pizzas.length > 0 ? ' Seu rascunho atual continua salvo!' : ''}`
    );
  }

  private buildStoneOnlyReply(): string {
    return (
      `Não trabalhamos com Pix nem pagamento online/app — ` +
      `o pagamento é feito *somente na maquininha Stone, na hora da retirada no balcão* ` +
      `(${this.config.acceptedStoneMethodsText}).`
    );
  }

  private buildMenuReply(): string {
    const tradicionais = this.catalog.flavors
      .filter((f) => f.available && f.category === 'TRADICIONAL')
      .map((f) => `• ${f.name} — ${formatBrl(f.priceLargeBrl)}`)
      .join('\n');
    const especiais = this.catalog.flavors
      .filter((f) => f.available && f.category === 'ESPECIAL')
      .map((f) => `• ${f.name} — ${formatBrl(f.priceLargeBrl)}`)
      .join('\n');
    const doces = this.catalog.flavors
      .filter((f) => f.available && f.category === 'DOCE')
      .map((f) => `• ${f.name} — ${formatBrl(f.priceLargeBrl)}`)
      .join('\n');
    const bordas = this.catalog.crusts
      .filter((c) => c.available)
      .map((c) => `${c.name} (+${formatBrl(c.priceBrl)})`)
      .join(', ');
    const bebidas = this.catalog.beverages
      .filter((b) => b.available)
      .map((b) => `• ${b.name} — ${formatBrl(b.priceBrl)}`)
      .join('\n');

    return (
      `🍕 *Cardápio Retirada no Balcão — ${this.config.brandName}*\n` +
      `Tamanho: *${this.catalog.pizzaSizeLabel} (${this.catalog.pizzaSlicesLabel})* — inteira ou meio-a-meio\n\n` +
      `*Tradicionais:*\n${tradicionais}\n\n` +
      `*Especiais:*\n${especiais}\n\n` +
      `*Doces:*\n${doces}\n\n` +
      `*Bordas recheadas:* ${bordas}\n\n` +
      `*Bebidas:*\n${bebidas}\n\n` +
      `📍 *Somente retirada no balcão* (${this.config.address})\n` +
      `💳 *Pagamento somente na maquininha Stone na retirada*\n\n` +
      `Observação: valores e itens de referência cadastrados para validação ([PREENCHER]). Me diga o que deseja pedir e o horário de retirada!`
    );
  }

  private buildOrderSummaryReply(session: ConversationSession): string {
    const lines: string[] = [];
    let total = 0;

    for (const pizza of session.draftOrder.pizzas) {
      lines.push(`• ${formatPizzaItemLine(pizza)}`);
      total += pizza.unitPriceBrl * pizza.quantity;
    }
    for (const bev of session.draftOrder.beverages) {
      const bevTotal = bev.unitPriceBrl * bev.quantity;
      lines.push(`• ${bev.quantity}x ${bev.name} — ${formatBrl(bevTotal)}`);
      total += bevTotal;
    }

    return (
      `Confira o resumo do seu pedido para *retirada no balcão*:\n\n` +
      `${lines.join('\n')}\n\n` +
      `*Total:* ${formatBrl(total)}\n` +
      `*Horário de retirada:* ${session.draftOrder.pickupTime}\n` +
      `*Local:* ${this.config.address}\n` +
      `*Pagamento:* Somente na maquininha Stone, no balcão na retirada.\n\n` +
      `Posso confirmar o pedido? Responda *Sim* para enviar para a cozinha ou me diga se deseja alterar algo.`
    );
  }

  private hasExplicitOrderVerb(normalized: string): boolean {
    return /\b(quero|queria|gostaria|manda|faz|fazer|pedir|me ve|bota|coloca|adiciona|pedido de)\b/.test(
      normalized,
    );
  }

  private hasConcreteCatalogItem(normalized: string): boolean {
    for (const f of this.catalog.flavors) {
      for (const alias of f.aliases) {
        if (buildWholeWordRegex(alias).test(normalized)) {
          return true;
        }
      }
    }
    for (const b of this.catalog.beverages) {
      for (const alias of b.aliases) {
        if (buildWholeWordRegex(alias).test(normalized)) {
          return true;
        }
      }
    }
    return false;
  }

  private hasOrderItemsInText(normalized: string): boolean {
    return (
      this.hasConcreteCatalogItem(normalized) ||
      /\b(pizza|coca|guarana|agua|borda)\b/.test(normalized)
    );
  }

  private detectContradiction(
    normalized: string,
  ): { options: string[]; question: string } | null {
    if (
      /\bsem cebola\b/.test(normalized) &&
      /\b(com cebola|bastante cebola|muita cebola|cebola extra|cebola normal)\b/.test(
        normalized,
      )
    ) {
      return {
        options: ['sem cebola', 'com cebola'],
        question:
          'Notei uma observação contraditória sobre a cebola ("sem cebola" e "com cebola"). Você prefere sua pizza *sem cebola* ou *com cebola*?',
      };
    }

    if (
      /\bsem borda\b/.test(normalized) &&
      /\bborda (de )?(catupiry|cheddar|cream cheese|chocolate)\b/.test(normalized)
    ) {
      return {
        options: ['sem borda', 'com borda recheada'],
        question:
          'Ficou um pouco confuso sobre a borda ("sem borda" e "borda recheada"). Você quer *sem borda recheada* ou *com borda recheada*?',
      };
    }

    if (
      /\bsem queijo\b/.test(normalized) &&
      /\b(quatro queijos|4 queijos|mussarela extra|queijo extra)\b/.test(normalized)
    ) {
      return {
        options: ['sem queijo', 'com queijo normal/extra'],
        question:
          'Você mencionou "sem queijo" junto com um sabor/adicional à base de queijo. Como prefere montar essa pizza?',
      };
    }

    return null;
  }

  private detectInvalidQuantity(normalized: string): {
    message: string;
    escalateOutOfMenu: boolean;
    quantityFound: number;
  } | null {
    const qtyPattern =
      /(^|[\s:])(-?\d+)\s*(pizza|pizzas|grande|grandes|coca|cocas|guarana|guaranas|agua|aguas|refrigerante|refrigerantes)\b/g;

    let match: RegExpExecArray | null;
    while ((match = qtyPattern.exec(normalized)) !== null) {
      const qty = Number(match[2]);
      if (qty <= 0) {
        return {
          message:
            `A quantidade (${qty}) precisa ser de pelo menos 1 unidade. Quantas unidades você gostaria de pedir?`,
          escalateOutOfMenu: false,
          quantityFound: qty,
        };
      }
      if (qty > this.config.maxPizzasPerOrder) {
        return {
          message:
            `Para pedidos acima de ${this.config.maxPizzasPerOrder} itens/pizzas (${qty} solicitados), nossa equipe atende pessoalmente para combinar forno e retirada.`,
          escalateOutOfMenu: true,
          quantityFound: qty,
        };
      }
    }

    // Caso texto tipo "zero pizza"
    if (/\bzero\s+(pizza|pizzas|coca|guarana)\b/.test(normalized)) {
      return {
        message:
          'A quantidade precisa ser de pelo menos 1 unidade. Qual item e quantidade você gostaria?',
        escalateOutOfMenu: false,
        quantityFound: 0,
      };
    }

    return null;
  }

  private detectUnsupportedSize(normalized: string): string | null {
    const match = normalized.match(
      /\b(broto|brotinho|pequena|media|gigante|familia)\b/,
    );
    if (!match) {
      return null;
    }
    return match[1] ?? null;
  }

  private extractPickupTime(normalized: string): TimeExtractionResult {
    // Verifica tempo relativo ("em 5 minutos", "daqui 10 min")
    const relMatch = normalized.match(
      /\b(?:em|daqui|daqui a)\s+(\d{1,3})\s*(?:min|minuto|minutos)\b/,
    );
    if (relMatch) {
      return {
        found: true,
        isRelativeMinutes: Number(relMatch[1]),
      };
    }

    // Captura horários no formato HH:MM ou HHhMM ou "as HHh" / "retirar as HH"
    const matches: string[] = [];
    const invalidMatches: string[] = [];

    const explicitColonRegex = /\b(\d{1,2})[:h](\d{2})\b/g;
    let m: RegExpExecArray | null;
    while ((m = explicitColonRegex.exec(normalized)) !== null) {
      const h = Number(m[1]);
      const min = Number(m[2]);
      if (h > 23 || min > 59) {
        invalidMatches.push(`${m[1]}:${m[2]}`);
      } else {
        matches.push(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
      }
    }

    // Formato "as 20h" / "para 21 horas" / "retirar as 20" (sem minutos)
    const hourOnlyRegex =
      /\b(?:as|para|para as|retirar as|retirada as|retirar|retirada)\s+(\d{1,2})\s*(?:h|hora|horas)?(?=\s|$|[.,!?])/g;
    while ((m = hourOnlyRegex.exec(normalized)) !== null) {
      const h = Number(m[1]);
      const fullSlice = m[0];
      // Evita duplicar se já tinha : ou hMM logo depois
      const afterIdx = m.index + fullSlice.length;
      const nextChar = normalized[afterIdx];
      if (nextChar === ':' || /\d/.test(nextChar ?? '')) {
        continue;
      }
      if (h > 23) {
        invalidMatches.push(`${m[1]}:00`);
      } else {
        const formatted = `${String(h).padStart(2, '0')}:00`;
        if (!matches.includes(formatted)) {
          matches.push(formatted);
        }
      }
    }

    // Caso isolado "20h" fora de "as 20h"
    const standaloneHRegex = /\b(\d{1,2})h(?=\s|$|[.,!?])/g;
    while ((m = standaloneHRegex.exec(normalized)) !== null) {
      const h = Number(m[1]);
      if (h > 23) {
        invalidMatches.push(`${m[1]}:00`);
      } else {
        const formatted = `${String(h).padStart(2, '0')}:00`;
        if (!matches.includes(formatted)) {
          matches.push(formatted);
        }
      }
    }

    if (invalidMatches.length > 0) {
      return {
        found: true,
        invalidFormatStr: invalidMatches[0],
      };
    }

    const unique = Array.from(new Set(matches));
    if (unique.length > 1) {
      return {
        found: true,
        multipleConflictingTimes: unique,
      };
    }

    if (unique.length === 1) {
      return {
        found: true,
        rawTimeStr: unique[0],
      };
    }

    return { found: false };
  }

  private validatePickupTime(
    extraction: TimeExtractionResult,
    now: Date,
  ): PickupTimeValidation {
    const localNow = getZonedDateInfo(now, this.config.timezone);
    const schedule = this.config.openingHours.find(
      (s) => s.dayOfWeek === localNow.dayOfWeek,
    );
    const suggestedSlots = this.computeAvailablePickupSlots(now);

    if (!schedule || !schedule.isOpen) {
      return {
        valid: false,
        reason: 'CLOSED_DAY',
        suggestedSlots: [],
        message:
          `Hoje (${schedule?.dayLabel ?? 'neste dia'}) não estamos abertos para retirada no balcão ([PREENCHER: confirmar dias de funcionamento]).`,
      };
    }

    if (extraction.invalidFormatStr) {
      return {
        valid: false,
        reason: 'INVALID_FORMAT',
        suggestedSlots,
        message:
          `O horário "${extraction.invalidFormatStr}" não é válido. ` +
          `Nosso funcionamento hoje vai das ${schedule.openTime} às ${schedule.closeTime} (última retirada às ${schedule.lastPickupTime}). ` +
          (suggestedSlots.length > 0
            ? `Horários disponíveis: ${suggestedSlots.slice(0, 4).join(', ')}.`
            : ''),
      };
    }

    let targetMinutes: number;
    let normalizedTime: string;

    if (typeof extraction.isRelativeMinutes === 'number') {
      targetMinutes = localNow.timeMinutes + extraction.isRelativeMinutes;
      const h = Math.floor(targetMinutes / 60) % 24;
      const m = targetMinutes % 60;
      normalizedTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    } else if (extraction.rawTimeStr) {
      const [hStr, mStr] = extraction.rawTimeStr.split(':');
      targetMinutes = Number(hStr) * 60 + Number(mStr);
      normalizedTime = extraction.rawTimeStr;
    } else {
      return {
        valid: false,
        reason: 'INVALID_FORMAT',
        suggestedSlots,
        message: 'Não consegui entender o horário de retirada. Pode informar no formato HH:mm (ex: 20:30)?',
      };
    }

    const openMinutes = this.hhmmToMinutes(schedule.openTime);
    const lastPickupMinutes = this.hhmmToMinutes(schedule.lastPickupTime);

    if (targetMinutes < openMinutes || targetMinutes > lastPickupMinutes) {
      return {
        valid: false,
        reason: 'OUTSIDE_HOURS',
        suggestedSlots,
        message:
          `O horário ${normalizedTime} está fora do nosso expediente de retirada hoje ` +
          `(${schedule.openTime} às ${schedule.lastPickupTime}, fechamento ${schedule.closeTime}). ` +
          (suggestedSlots.length > 0
            ? `Temos horários disponíveis às: ${suggestedSlots.slice(0, 4).join(', ')}. Qual prefere?`
            : 'Hoje já encerramos as janelas de retirada.'),
      };
    }

    const minAllowedMinutes = localNow.timeMinutes + this.config.minPrepLeadMinutes;
    if (targetMinutes < minAllowedMinutes) {
      return {
        valid: false,
        reason: 'TOO_SOON',
        suggestedSlots,
        message:
          `Para ${normalizedTime} não dá tempo de assar no ponto certo — nosso tempo mínimo de preparo é de ${this.config.minPrepLeadMinutes} minutos. ` +
          (suggestedSlots.length > 0
            ? `Os próximos horários disponíveis são: ${suggestedSlots.slice(0, 4).join(', ')}. Qual prefere?`
            : 'Hoje já não há mais janelas disponíveis.'),
      };
    }

    return {
      valid: true,
      normalizedTime,
      suggestedSlots,
    };
  }

  private computeAvailablePickupSlots(now: Date): string[] {
    const localNow = getZonedDateInfo(now, this.config.timezone);
    const schedule = this.config.openingHours.find(
      (s) => s.dayOfWeek === localNow.dayOfWeek,
    );
    if (!schedule || !schedule.isOpen) {
      return [];
    }

    const openMinutes = this.hhmmToMinutes(schedule.openTime);
    const lastMinutes = this.hhmmToMinutes(schedule.lastPickupTime);
    const interval = this.config.pickupSlotIntervalMinutes;
    const earliest = Math.max(
      openMinutes,
      localNow.timeMinutes + this.config.minPrepLeadMinutes,
    );
    const roundedStart = Math.ceil(earliest / interval) * interval;

    const slots: string[] = [];
    for (let t = roundedStart; t <= lastMinutes; t += interval) {
      const h = Math.floor(t / 60);
      const m = t % 60;
      slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
    return slots;
  }

  private hhmmToMinutes(hhmm: string): number {
    const [h, m] = hhmm.split(':');
    return Number(h ?? 0) * 60 + Number(m ?? 0);
  }

  private parseOrderRequest(normalized: string): {
    pizzas: DraftPizzaItem[];
    beverages: DraftBeverageItem[];
    ambiguousSplit?: {
      flavors: PizzaFlavor[];
      crust?: StuffedCrustOption;
      addons: PizzaAddonOption[];
      notes?: string;
    };
    ambiguousBeverage?: 'COCA' | 'GUARANA';
    unknownItemText?: string;
  } {
    let remaining = normalized;

    // 1. Extrai e remove bebidas primeiro para não interferir nos sabores de pizza
    const beverages = this.matchBeverages(remaining);
    remaining = this.stripMatchedBeverages(remaining);

    // Verifica menção genérica de Coca/Guaraná sem volume
    let ambiguousBeverage: 'COCA' | 'GUARANA' | undefined;
    if (beverages.length === 0) {
      if (/\bcoca(?:\s*-?\s*cola)?\b/.test(remaining)) {
        ambiguousBeverage = 'COCA';
        remaining = remaining.replace(/\bcoca(?:\s*-?\s*cola)?\b/g, ' ');
      } else if (/\bguarana\b/.test(remaining)) {
        ambiguousBeverage = 'GUARANA';
        remaining = remaining.replace(/\bguarana\b/g, ' ');
      }
    }

    // 2. Extrai bordas, adicionais e observações
    const crust = this.matchCrust(remaining);
    if (crust) {
      remaining = this.stripAliases(remaining, crust.aliases);
    }

    const addons = this.matchAddons(remaining);
    for (const addon of addons) {
      remaining = this.stripAliases(remaining, addon.aliases);
    }

    const { notes, cleanedText } = this.extractAndStripNotes(remaining);
    remaining = cleanedText;

    // 3. Remove termos de horário para limpar a string
    remaining = remaining
      .replace(/\b(?:para\s+)?(?:retirar|retirada)\s+(?:no\s+balcao\s+)?(?:as|para)?\s*\d{1,2}[:h]?\d{0,2}\b/g, ' ')
      .replace(/\b\d{1,2}[:h]\d{2}\b/g, ' ')
      .replace(/\b\d{1,2}h\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // 4. Verifica se há múltiplas pizzas explícitas (ex: "2 pizzas: uma de X e uma de Y")
    const explicitMultiPizzaMatch = remaining.match(
      /\b(2|duas|3|tres)\s+pizzas?\b/,
    );
    const clauseSplitters = /\b(?:uma\s+(?:de|meio)|e\s+uma\s+(?:de|meio)|e\s+outra\s+(?:de|meio))\b/;

    if (
      explicitMultiPizzaMatch ||
      clauseSplitters.test(remaining)
    ) {
      const multiResult = this.parseMultiPizzaText(remaining, crust, addons, notes);
      if (multiResult.pizzas.length > 0) {
        return {
          pizzas: multiResult.pizzas,
          beverages,
          ambiguousBeverage,
        };
      }
    }

    // 5. Extrai sabores na cláusula única
    const { matchedFlavors, leftovers } = this.extractFlavorsLongestFirst(remaining);

    if (matchedFlavors.length === 0) {
      if (ambiguousBeverage) {
        return { pizzas: [], beverages, ambiguousBeverage };
      }
      if (beverages.length > 0) {
        return { pizzas: [], beverages };
      }

      const unknownItemText = this.detectUnknownItemName(normalized, leftovers);
      if (unknownItemText) {
        return { pizzas: [], beverages: [], unknownItemText };
      }
      return { pizzas: [], beverages: [] };
    }

    const hasHalfIndicator =
      /\b(meio|meia|metade|1\/2|meio a meio|meio-a-meio)\b/.test(remaining);

    const unknownCombined = this.detectUnknownItemName(leftovers, leftovers);
    if (unknownCombined) {
      return { pizzas: [], beverages: [], unknownItemText: unknownCombined };
    }

    if (matchedFlavors.length === 1) {
      if (hasHalfIndicator) {
        const halfUnknownMatch = leftovers.match(
          /\b(?:meio|meia|metade|1\/2)\s+(?:de\s+)?([a-z]{4,24})/,
        );
        const suspect = halfUnknownMatch?.[1];
        if (
          suspect &&
          !['meio', 'meia', 'metade', 'pizza', 'grande', 'borda', 'cebola', 'para', 'retirar', 'retirada'].includes(
            suspect,
          )
        ) {
          return {
            pizzas: [],
            beverages: [],
            unknownItemText: `sabor ${suspect}`,
          };
        }
      }

      const qty = this.extractSinglePizzaQuantity(remaining);
      const flavor = matchedFlavors[0]!;
      const unitPrice = this.computePizzaUnitPrice(
        flavor,
        undefined,
        crust,
        addons,
      );

      return {
        pizzas: [
          {
            id: `item-${randomUUID().slice(0, 8)}`,
            quantity: qty,
            flavors: [{ id: flavor.id, name: flavor.name, fraction: 1 }],
            crust: crust
              ? { id: crust.id, name: crust.name, priceBrl: crust.priceBrl }
              : undefined,
            addons: addons.map((a) => ({
              id: a.id,
              name: a.name,
              priceBrl: a.priceBrl,
            })),
            notes,
            unitPriceBrl: unitPrice,
          },
        ],
        beverages,
        ambiguousBeverage,
      };
    }

    if (matchedFlavors.length === 2 && hasHalfIndicator) {
      const qty = this.extractSinglePizzaQuantity(remaining);
      const [flavorA, flavorB] = matchedFlavors as [PizzaFlavor, PizzaFlavor];
      const unitPrice = this.computePizzaUnitPrice(
        flavorA,
        flavorB,
        crust,
        addons,
      );

      return {
        pizzas: [
          {
            id: `item-${randomUUID().slice(0, 8)}`,
            quantity: qty,
            flavors: [
              { id: flavorA.id, name: flavorA.name, fraction: 0.5 },
              { id: flavorB.id, name: flavorB.name, fraction: 0.5 },
            ],
            crust: crust
              ? { id: crust.id, name: crust.name, priceBrl: crust.priceBrl }
              : undefined,
            addons: addons.map((a) => ({
              id: a.id,
              name: a.name,
              priceBrl: a.priceBrl,
            })),
            notes,
            unitPriceBrl: unitPrice,
          },
        ],
        beverages,
        ambiguousBeverage,
      };
    }

    // 2+ sabores sem indicador explícito de meio-a-meio ou múltiplas pizzas -> AMBÍGUO!
    return {
      pizzas: [],
      beverages,
      ambiguousSplit: {
        flavors: matchedFlavors,
        crust,
        addons,
        notes,
      },
      ambiguousBeverage,
    };
  }

  private parseMultiPizzaText(
    remaining: string,
    sharedCrust: StuffedCrustOption | undefined,
    sharedAddons: PizzaAddonOption[],
    sharedNotes: string | undefined,
  ): { pizzas: DraftPizzaItem[] } {
    // Divide por conectores comuns entre pizzas ("e uma", "e outra", ",", ";", "+")
    const segments = remaining
      .split(/\s*(?:,|;|\+|\be\s+(?=uma|outra|1\s+pizza|meio|metade))\s*/g)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const pizzas: DraftPizzaItem[] = [];

    // Caso especial: "2 pizzas de calabresa"
    if (segments.length === 1) {
      const qtyMatch = remaining.match(/\b(2|duas|3|tres)\s+pizzas?\b/);
      const { matchedFlavors } = this.extractFlavorsLongestFirst(remaining);
      if (qtyMatch && matchedFlavors.length === 1) {
        const qty =
          qtyMatch[1] === 'duas' || qtyMatch[1] === '2'
            ? 2
            : qtyMatch[1] === 'tres' || qtyMatch[1] === '3'
              ? 3
              : 1;
        const flavor = matchedFlavors[0]!;
        pizzas.push({
          id: `item-${randomUUID().slice(0, 8)}`,
          quantity: qty,
          flavors: [{ id: flavor.id, name: flavor.name, fraction: 1 }],
          crust: sharedCrust
            ? {
                id: sharedCrust.id,
                name: sharedCrust.name,
                priceBrl: sharedCrust.priceBrl,
              }
            : undefined,
          addons: sharedAddons.map((a) => ({
            id: a.id,
            name: a.name,
            priceBrl: a.priceBrl,
          })),
          notes: sharedNotes,
          unitPriceBrl: this.computePizzaUnitPrice(
            flavor,
            undefined,
            sharedCrust,
            sharedAddons,
          ),
        });
        return { pizzas };
      }
    }

    for (const seg of segments) {
      const { matchedFlavors } = this.extractFlavorsLongestFirst(seg);
      if (matchedFlavors.length === 0) {
        continue;
      }
      const isHalf = /\b(meio|meia|metade|1\/2)\b/.test(seg);
      if (matchedFlavors.length === 2 && isHalf) {
        const [fA, fB] = matchedFlavors as [PizzaFlavor, PizzaFlavor];
        pizzas.push({
          id: `item-${randomUUID().slice(0, 8)}`,
          quantity: 1,
          flavors: [
            { id: fA.id, name: fA.name, fraction: 0.5 },
            { id: fB.id, name: fB.name, fraction: 0.5 },
          ],
          crust: sharedCrust
            ? {
                id: sharedCrust.id,
                name: sharedCrust.name,
                priceBrl: sharedCrust.priceBrl,
              }
            : undefined,
          addons: sharedAddons.map((a) => ({
            id: a.id,
            name: a.name,
            priceBrl: a.priceBrl,
          })),
          notes: sharedNotes,
          unitPriceBrl: this.computePizzaUnitPrice(
            fA,
            fB,
            sharedCrust,
            sharedAddons,
          ),
        });
      } else {
        for (const f of matchedFlavors) {
          pizzas.push({
            id: `item-${randomUUID().slice(0, 8)}`,
            quantity: 1,
            flavors: [{ id: f.id, name: f.name, fraction: 1 }],
            crust: sharedCrust
              ? {
                  id: sharedCrust.id,
                  name: sharedCrust.name,
                  priceBrl: sharedCrust.priceBrl,
                }
              : undefined,
            addons: sharedAddons.map((a) => ({
              id: a.id,
              name: a.name,
              priceBrl: a.priceBrl,
            })),
            notes: sharedNotes,
            unitPriceBrl: this.computePizzaUnitPrice(
              f,
              undefined,
              sharedCrust,
              sharedAddons,
            ),
          });
        }
      }
    }

    return { pizzas };
  }

  private extractFlavorsLongestFirst(text: string): {
    matchedFlavors: PizzaFlavor[];
    leftovers: string;
  } {
    let working = text;
    const aliasPairs: { alias: string; flavor: PizzaFlavor; pos: number }[] = [];

    const allAliases: { alias: string; flavor: PizzaFlavor }[] = [];
    for (const flavor of this.catalog.flavors) {
      if (!flavor.available) {
        continue;
      }
      for (const alias of flavor.aliases) {
        allAliases.push({ alias: normalizeTextForMatching(alias), flavor });
      }
    }

    // Ordena do alias mais longo para o mais curto para evitar colisão (ex: "frango com catupiry" antes de "frango")
    allAliases.sort((a, b) => b.alias.length - a.alias.length);

    const seenIds = new Set<string>();
    for (const entry of allAliases) {
      const regex = buildWholeWordRegex(entry.alias);
      const foundMatch = regex.exec(working);
      if (foundMatch) {
        if (!seenIds.has(entry.flavor.id)) {
          seenIds.add(entry.flavor.id);
          aliasPairs.push({
            alias: entry.alias,
            flavor: entry.flavor,
            pos: foundMatch.index,
          });
        }
        // Substitui trecho consumido por marcador § para evitar colisão em detecção de item desconhecido
        working = working.replace(regex, '$1§');
      }
    }

    aliasPairs.sort((a, b) => a.pos - b.pos);
    return {
      matchedFlavors: aliasPairs.map((p) => p.flavor),
      leftovers: working.replace(/\s+/g, ' ').trim(),
    };
  }

  private matchCrust(normalized: string): StuffedCrustOption | undefined {
    for (const crust of this.catalog.crusts) {
      if (!crust.available) {
        continue;
      }
      for (const alias of crust.aliases) {
        if (buildWholeWordRegex(alias).test(normalized)) {
          return crust;
        }
      }
    }
    return undefined;
  }

  private matchAddons(normalized: string): PizzaAddonOption[] {
    const matched: PizzaAddonOption[] = [];
    for (const addon of this.catalog.addons) {
      if (!addon.available) {
        continue;
      }
      for (const alias of addon.aliases) {
        if (buildWholeWordRegex(alias).test(normalized)) {
          matched.push(addon);
          break;
        }
      }
    }
    return matched;
  }

  private matchBeverages(normalized: string): DraftBeverageItem[] {
    const items: DraftBeverageItem[] = [];
    const sortedBevs = [...this.catalog.beverages]
      .filter((b) => b.available)
      .sort((a, b) => {
        const maxA = Math.max(...a.aliases.map((x) => x.length));
        const maxB = Math.max(...b.aliases.map((x) => x.length));
        return maxB - maxA;
      });

    let working = normalized;
    for (const bev of sortedBevs) {
      for (const alias of bev.aliases) {
        const regex = new RegExp(
          `(?:(\\d+|uma|um|duas|dois)\\s+)?${escapeRegex(normalizeTextForMatching(alias))}(?=$|[^a-z0-9])`,
        );
        const match = regex.exec(working);
        if (match) {
          const qtyToken = match[1];
          const qty = this.parseWordOrNumberQty(qtyToken);
          items.push(this.toDraftBeverage(bev, qty));
          working = working.replace(match[0], ' ');
          break;
        }
      }
    }
    return items;
  }

  private stripMatchedBeverages(normalized: string): string {
    let working = normalized;
    const allAliases = this.catalog.beverages
      .flatMap((b) => b.aliases)
      .sort((a, b) => b.length - a.length);
    for (const alias of allAliases) {
      working = working.replace(buildWholeWordRegex(alias), ' ');
    }
    return working.replace(/\s+/g, ' ').trim();
  }

  private stripAliases(text: string, aliases: string[]): string {
    let working = text;
    for (const alias of [...aliases].sort((a, b) => b.length - a.length)) {
      working = working.replace(buildWholeWordRegex(alias), ' ');
    }
    return working.replace(/\s+/g, ' ').trim();
  }

  private extractAndStripNotes(normalized: string): {
    notes: string | undefined;
    cleanedText: string;
  } {
    const notePatterns = [
      /\bsem cebola\b/,
      /\bsem azeitona\b/,
      /\bsem oregano\b/,
      /\bsem pimentao\b/,
      /\bsem tomate\b/,
      /\bbem assad[ao]\b/,
      /\bpouco assad[ao]\b/,
      /\bmassa fina\b/,
      /\bcortad[ao] em \d+\b/,
      /\bcapricha(?:r)? no oregano\b/,
    ];
    const found: string[] = [];
    let working = normalized;
    for (const pattern of notePatterns) {
      const m = working.match(pattern);
      if (m) {
        found.push(m[0]);
        working = working.replace(new RegExp(pattern.source, 'g'), ' ');
      }
    }
    return {
      notes: found.length > 0 ? found.join(', ') : undefined,
      cleanedText: working.replace(/\s+/g, ' ').trim(),
    };
  }

  private extractSinglePizzaQuantity(normalized: string): number {
    const m = normalized.match(/\b(\d+|uma|duas|tres)\s+(?:pizza|pizzas|grande|grandes)\b/);
    if (!m) {
      return 1;
    }
    return this.parseWordOrNumberQty(m[1]);
  }

  private parseWordOrNumberQty(token?: string): number {
    if (!token) {
      return 1;
    }
    if (token === 'um' || token === 'uma') {
      return 1;
    }
    if (token === 'dois' || token === 'duas') {
      return 2;
    }
    if (token === 'tres') {
      return 3;
    }
    const parsed = Number(token);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  }

  private computePizzaUnitPrice(
    flavorA: PizzaFlavor,
    flavorB: PizzaFlavor | undefined,
    crust: StuffedCrustOption | undefined,
    addons: PizzaAddonOption[],
  ): number {
    let price = flavorB
      ? calculateHalfAndHalfPrice(
          flavorA,
          flavorB,
          this.catalog.halfAndHalfPricingRule,
        )
      : flavorA.priceLargeBrl;

    if (crust) {
      price += crust.priceBrl;
    }
    for (const addon of addons) {
      price += addon.priceBrl;
    }
    return Number(price.toFixed(2));
  }

  private toDraftBeverage(bev: BeverageOption, qty: number): DraftBeverageItem {
    return {
      id: `item-${randomUUID().slice(0, 8)}`,
      beverageId: bev.id,
      name: bev.name,
      quantity: qty,
      unitPriceBrl: bev.priceBrl,
    };
  }

  private detectUnknownItemName(
    normalized: string,
    _leftovers: string,
  ): string | null {
    const nonPizzaItems = [
      'hamburguer',
      'x-bacon',
      'x-tudo',
      'sushi',
      'temaki',
      'lasanha',
      'macarrao',
      'esfiha',
      'pastel',
      'batata frita',
      'acai',
      'sorvete',
      'calzone',
      'cerveja',
      'chopp',
    ];
    for (const item of nonPizzaItems) {
      if (buildWholeWordRegex(item).test(normalized)) {
        return item;
      }
    }

    const pizzaOfMatch = normalized.match(
      /\bpizza(?:\s+grande)?\s+de\s+([a-z0-9\s]{3,28})/,
    );
    if (pizzaOfMatch) {
      const candidate = pizzaOfMatch[1]!
        .replace(/\b(?:para|retirar|retirada|com|sem|as|no|balcao)\b.*$/, '')
        .trim();
      if (candidate.length >= 3) {
        return `pizza de ${candidate}`;
      }
    }

    if (this.hasExplicitOrderVerb(normalized) && /\b(quero|queria|manda|pedir)\s+(?:um|uma|1)\s+([a-z]{4,20})/.test(normalized)) {
      const m = normalized.match(/\b(?:quero|queria|manda|pedir)\s+(?:um|uma|1)\s+([a-z]{4,20})/);
      const word = m?.[1];
      if (
        word &&
        !['pizza', 'grande', 'cardapio', 'menu', 'pedido', 'sabor', 'refrigerante'].includes(
          word,
        )
      ) {
        return word;
      }
    }

    return null;
  }

  private async sendReply(
    session: ConversationSession,
    replyText: string,
    replyToMessageId: string,
    now: Date,
  ): Promise<void> {
    await this.metaClient.sendTextMessage(session.customerPhone, replyText, {
      replyToMessageId,
    });
    session.messages.push({
      id: `ai-${randomUUID().slice(0, 8)}`,
      role: 'AI',
      text: replyText,
      timestamp: now.toISOString(),
    });
    session.updatedAt = now.toISOString();
  }
}

export type { HandoffReason };
