import { normalizeTextForMatching } from '../domain/phone.js';
import { InMemoryHandoffRepository } from '../domain/repositories.js';
import type {
  ConversationSession,
  HandoffReason,
  HandoffRecord,
} from '../domain/types.js';
import type { MetaWhatsAppClient } from '../meta/client.js';
import type { CoexistenceManager } from '../meta/coexistence.js';
import type { InternalChannelFlow } from './internal.js';

export interface HandoffDetectionResult {
  shouldHandoff: boolean;
  primaryReason?: HandoffReason;
  secondaryReasons: HandoffReason[];
  triggeredBy?: HandoffRecord['triggeredBy'];
  sentimentScore: number;
  isCriticalComplaint: boolean;
}

const REQUESTED_HUMAN_PATTERNS: RegExp[] = [
  /\bfalar com\b.*\b(atendente|humano|pessoa|gerente|alguem|responsavel|lucas|geison|taliene)\b/,
  /\bquero\b.*\b(atendente|humano|uma pessoa|gerente)\b/,
  /\bpassa (para|pra)\b.*\b(atendente|humano|gerente|pessoa)\b/,
  /\bchama (o )?(gerente|atendente|lucas|geison)\b/,
  /\bnao quero\b.*\b(robo|bot|ia|maquina|automatico)\b/,
  /\batendimento humano\b/,
  /\bme transfere\b/,
];

const ORDER_ISSUE_PATTERNS: RegExp[] = [
  /\b(meu )?pedido\b.*\b(atrasad|atrasou|demorando|veio errad|errad|fri[oa]|faltando|trocad)\b/,
  /\b(a )?pizza\b.*\b(veio|chegou|estava|ta)\b.*\b(fri[oa]|errad|queimad|crua|faltando|trocad)\b/,
  /\bcade (o |a )?(meu pedido|minha pizza|meu refrigerante)\b/,
  /\bfaz \d+\s*(hora|horas|minuto|minutos)\b.*\b(pedi|esperando|nada|atras|cade)\b/,
  /\bveio faltando\b/,
  /\bitem errado\b/,
  /\bpedido errado\b/,
  /\berraram\b.*\bpedido\b/,
  /\bfaltou a borda\b/,
  /\bfaltou (o|a) \b/,
  /\bcobraram errado\b/,
];

const COMPLAINT_PATTERNS: RegExp[] = [
  /\bdemora absurda\b/,
  /\babsurdo\b/,
  /\blixo\b/,
  /\bpessim[oa]\b/,
  /\bhorrivel\b/,
  /\bvergonha\b/,
  /\bfalta de respeito\b/,
  /\bdescaso\b/,
  /\breclamacao\b/,
  /\breclamar\b/,
  /\bindignad[oa]\b/,
  /\birritad[oa]\b/,
  /\bnunca mais (compro|volto|peco)\b/,
  /\bperderam um cliente\b/,
  /\bprocon\b/,
  /\bporcaria\b/,
  /\bbosta\b/,
  /\bmerda\b/,
  /\bpalhacada\b/,
  /\bridicul[oa]\b/,
  /\bincompetente\b/,
  /\bdescaso total\b/,
  /\bpior atendimento\b/,
];

const OUT_OF_MENU_SPECIAL_PATTERNS: RegExp[] = [
  /\b(evento|festa|aniversario|confraternizacao)\b.*\b(\d+|pessoas|convidados|pizzas)\b/,
  /\bsem gluten\b/,
  /\bmassa integral\b/,
  /\bvegana especial\b/,
  /\bfora do cardapio\b/,
  /\bpedido especial\b/,
  /\bencomenda especial\b/,
  /\bpersonalizad[oa] diferente\b/,
];

function computeNegativeSentimentScore(rawText: string, normalized: string): number {
  let score = 0;

  for (const pattern of COMPLAINT_PATTERNS) {
    if (pattern.test(normalized)) {
      score -= 0.45;
    }
  }
  for (const pattern of ORDER_ISSUE_PATTERNS) {
    if (pattern.test(normalized)) {
      score -= 0.3;
    }
  }

  // Verifica caixa alta agressiva (gritando no WhatsApp)
  const letters = rawText.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  if (letters.length >= 16) {
    const upperCount = letters.replace(/[^A-ZÀ-Ý]/g, '').length;
    const upperRatio = upperCount / letters.length;
    const hasNegativeCue =
      /\b(demora|nada|cade|errad|fri[oa]|absurdo|gerente|atendente|pizza|hora|pessimo|lixo)\b/.test(
        normalized,
      ) || /!!+/.test(rawText);
    if (upperRatio >= 0.7 && hasNegativeCue) {
      score -= 0.45;
    }
  }

  if ((rawText.match(/!/g) ?? []).length >= 2 && score < 0) {
    score -= 0.15;
  }

  return Math.max(-1, Number(score.toFixed(2)));
}

/**
 * Avalia deterministicamente + via heurística de sentimento se a conversa
 * deve ser repassada para atendimento humano no mesmo número.
 */
export function detectHandoffTrigger(
  rawText: string,
  session?: Pick<ConversationSession, 'outOfMenuAttempts'>,
): HandoffDetectionResult {
  const normalized = normalizeTextForMatching(rawText);
  const matched = new Set<HandoffReason>();
  const sentimentScore = computeNegativeSentimentScore(rawText, normalized);

  const requestedHuman = REQUESTED_HUMAN_PATTERNS.some((re) => re.test(normalized));
  if (requestedHuman) {
    matched.add('REQUESTED_HUMAN');
  }

  const orderIssue = ORDER_ISSUE_PATTERNS.some((re) => re.test(normalized));
  if (orderIssue) {
    matched.add('ORDER_ISSUE');
  }

  const explicitComplaint = COMPLAINT_PATTERNS.some((re) => re.test(normalized));
  const aggressiveCapsComplaint = sentimentScore <= -0.45;
  if (explicitComplaint || aggressiveCapsComplaint) {
    matched.add('COMPLAINT');
  }

  const outOfMenuSpecial =
    OUT_OF_MENU_SPECIAL_PATTERNS.some((re) => re.test(normalized)) ||
    (session?.outOfMenuAttempts ?? 0) >= 2;
  if (outOfMenuSpecial && !requestedHuman && !orderIssue && !explicitComplaint) {
    matched.add('OUT_OF_MENU');
  }

  if (matched.size === 0) {
    return {
      shouldHandoff: false,
      secondaryReasons: [],
      sentimentScore,
      isCriticalComplaint: false,
    };
  }

  // Precedência determinística para o motivo principal
  let primaryReason: HandoffReason;
  let triggeredBy: HandoffRecord['triggeredBy'];

  if (matched.has('COMPLAINT')) {
    primaryReason = 'COMPLAINT';
    triggeredBy = 'SENTIMENT_HEURISTIC';
  } else if (matched.has('ORDER_ISSUE')) {
    primaryReason = 'ORDER_ISSUE';
    triggeredBy = 'RULE_ORDER_ISSUE';
  } else if (matched.has('OUT_OF_MENU')) {
    primaryReason = 'OUT_OF_MENU';
    triggeredBy = 'RULE_OUT_OF_MENU';
  } else {
    primaryReason = 'REQUESTED_HUMAN';
    triggeredBy = 'RULE_REQUESTED_HUMAN';
  }

  const secondaryReasons = Array.from(matched).filter((r) => r !== primaryReason);
  const isCriticalComplaint =
    primaryReason === 'COMPLAINT' ||
    matched.has('COMPLAINT') ||
    sentimentScore <= -0.6;

  return {
    shouldHandoff: true,
    primaryReason,
    secondaryReasons,
    triggeredBy,
    sentimentScore,
    isCriticalComplaint,
  };
}

export interface ExecuteHandoffParams {
  session: ConversationSession;
  reason: HandoffReason;
  secondaryReasons?: HandoffReason[];
  triggeredBy: HandoffRecord['triggeredBy'];
  sentimentScore?: number;
  summary: string;
  replyToMessageId?: string;
  isCriticalComplaint?: boolean;
  now?: Date;
}

export interface ExecuteHandoffResult {
  handoffRecord: HandoffRecord;
  customerReplyText: string;
}

export class HandoffFlow {
  private readonly handoffRepo: InMemoryHandoffRepository;
  private readonly coexistence: CoexistenceManager;
  private readonly metaClient: MetaWhatsAppClient;
  private readonly internalChannel: InternalChannelFlow;

  constructor(params: {
    handoffRepo: InMemoryHandoffRepository;
    coexistence: CoexistenceManager;
    metaClient: MetaWhatsAppClient;
    internalChannel: InternalChannelFlow;
  }) {
    this.handoffRepo = params.handoffRepo;
    this.coexistence = params.coexistence;
    this.metaClient = params.metaClient;
    this.internalChannel = params.internalChannel;
  }

  async executeHandoff(
    params: ExecuteHandoffParams,
  ): Promise<ExecuteHandoffResult> {
    const now = params.now ?? new Date();
    const nowIso = now.toISOString();
    const { session, reason } = params;

    const handoffRecord = this.handoffRepo.create({
      customerPhone: session.customerPhone,
      customerName: session.customerName,
      reason,
      secondaryReasons: params.secondaryReasons ?? [],
      triggeredBy: params.triggeredBy,
      sentimentScore: params.sentimentScore ?? 0,
      summary: params.summary,
      recentMessages: session.messages.slice(-8),
      createdAt: nowIso,
    });

    // Pausa o bot mantendo o mesmo número de WhatsApp via Coexistência Meta
    this.coexistence.pauseForHandoff(
      session.customerPhone,
      handoffRecord.id,
      reason,
      now,
    );

    const customerReplyText = this.buildEmpatheticHandoffMessage(
      reason,
      session.customerName,
    );

    await this.metaClient.sendTextMessage(
      session.customerPhone,
      customerReplyText,
      {
        replyToMessageId: params.replyToMessageId,
        metadata: {
          handoffId: handoffRecord.id,
          reason,
        },
      },
    );

    session.messages.push({
      id: `ai-hoff-${handoffRecord.id}`,
      role: 'AI',
      text: customerReplyText,
      timestamp: nowIso,
    });
    session.updatedAt = nowIso;

    this.internalChannel.notifyHandoffEscalation({
      reason,
      customerPhone: session.customerPhone,
      customerName: session.customerName,
      summary: params.summary,
      handoffId: handoffRecord.id,
      isCriticalComplaint: params.isCriticalComplaint,
      now,
    });

    return { handoffRecord, customerReplyText };
  }

  private buildEmpatheticHandoffMessage(
    reason: HandoffReason,
    customerName?: string,
  ): string {
    const prefix = customerName ? `${customerName}, ` : '';

    switch (reason) {
      case 'COMPLAINT':
        return (
          `${prefix}sinto muito mesmo pelo transtorno com a sua experiência no Minas Tchê. ` +
          `Entendo totalmente a sua chateação e já acionei um responsável da nossa equipe para ` +
          `atender você pessoalmente por aqui mesmo, neste mesmo WhatsApp, com prioridade.`
        );
      case 'ORDER_ISSUE':
        return (
          `${prefix}peço desculpas pelo ocorrido com o seu pedido. ` +
          `Já encaminhei os detalhes para a nossa equipe verificar imediatamente e ` +
          `continuar o atendimento com você aqui mesmo neste número.`
        );
      case 'OUT_OF_MENU':
        return (
          `${prefix}como se trata de uma solicitação especial fora do cardápio padrão de retirada, ` +
          `vou chamar um atendente da nossa equipe para conversar com você aqui mesmo neste WhatsApp ` +
          `e ver a melhor forma de te atender.`
        );
      case 'REQUESTED_HUMAN':
        return (
          `${prefix}combinado! Já avisei um atendente da nossa equipe para continuar seu ` +
          `atendimento aqui mesmo neste WhatsApp. Em instantes alguém da casa assume a conversa.`
        );
    }
  }
}
