import type { CatalogConfig } from '../config/catalog.js';
import type { RestaurantConfig } from '../config/restaurant.js';
import {
  InMemoryGovernanceRepository,
  InMemoryHandoffRepository,
} from '../domain/repositories.js';
import type {
  AgentMetricsSnapshot,
  HandoffReason,
  InternalAlert,
  InternalRecipient,
  SuggestionCategory,
  SuggestionItem,
  SuggestionPatch,
} from '../domain/types.js';

export interface DailySummaryInput {
  dateLabel: string;
  metrics: AgentMetricsSnapshot;
  missingInfoCount: number;
  now?: Date;
}

export interface DailySummaryDispatchResult {
  geisonAlert: InternalAlert;
  lucasAlert: InternalAlert;
}

export interface MissingOperationalInfoInput {
  category: 'MENU_ITEM' | 'PRICE' | 'HOURS' | 'YUNES_CONFIG' | 'GENERAL';
  detail: string;
  customerQuery?: string;
  suggestedFieldMarker?: string;
  now?: Date;
}

export interface ProposeSuggestionInput {
  category: SuggestionCategory;
  title: string;
  description: string;
  proposedBy: 'AI_AGENT' | 'LUCAS' | 'GEISON';
  proposedPatch: SuggestionPatch;
  now?: Date;
}

/**
 * Canal interno de comunicação e governança para Geison (Dono) e Lucas (Gestor).
 * - Tom diferente por destinatário:
 *   - Geison: executivo, direto, foco em faturamento, impacto no negócio e exceções críticas.
 *   - Lucas: operacional, detalhado, acionável, foco em fila, cardápio/preços `[PREENCHER]` e repasses.
 * - Governança estrita: sugestões nascem com `PENDING_APPROVAL` e NUNCA alteram
 *   o estado operacional sem aprovação humana explícita (`approveSuggestion`).
 */
export class InternalChannelFlow {
  private readonly config: RestaurantConfig;
  private readonly catalog: CatalogConfig;
  private readonly governanceRepo: InMemoryGovernanceRepository;
  private readonly handoffRepo: InMemoryHandoffRepository;

  constructor(params: {
    config: RestaurantConfig;
    catalog: CatalogConfig;
    governanceRepo: InMemoryGovernanceRepository;
    handoffRepo: InMemoryHandoffRepository;
  }) {
    this.config = params.config;
    this.catalog = params.catalog;
    this.governanceRepo = params.governanceRepo;
    this.handoffRepo = params.handoffRepo;
  }

  notifyHandoffEscalation(params: {
    reason: HandoffReason;
    customerPhone: string;
    customerName?: string;
    summary: string;
    handoffId: string;
    isCriticalComplaint?: boolean;
    now?: Date;
  }): InternalAlert[] {
    const timestamp = (params.now ?? new Date()).toISOString();
    const alerts: InternalAlert[] = [];
    const who = params.customerName
      ? `${params.customerName} (${params.customerPhone})`
      : params.customerPhone;

    // Lucas sempre recebe o detalhe operacional acionável do repasse
    const lucasAlert = this.governanceRepo.addAlert({
      recipient: 'lucas',
      category: 'HANDOFF_ESCALATION',
      severity:
        params.reason === 'COMPLAINT' || params.reason === 'ORDER_ISSUE'
          ? 'CRITICAL'
          : 'WARNING',
      title: `[Operação] Repasse ${params.reason} — ${who}`,
      body: [
        `Ação necessária no WhatsApp Business App (mesmo número): assumir conversa de ${who}.`,
        `Motivo: ${params.reason} | Protocolo: ${params.handoffId}`,
        `Resumo operacional: ${params.summary}`,
        `Status da IA: pausada automaticamente para evitar conflito de resposta.`,
      ].join('\n'),
      metadata: {
        handoffId: params.handoffId,
        reason: params.reason,
        customerPhone: params.customerPhone,
      },
      createdAt: timestamp,
    });
    alerts.push(lucasAlert);

    // Geison recebe somente se for exceção crítica (reclamação grave ou falha crítica)
    if (params.isCriticalComplaint || params.reason === 'COMPLAINT') {
      const geisonAlert = this.governanceRepo.addAlert({
        recipient: 'geison',
        category: 'COMPLAINT_CRITICAL',
        severity: 'CRITICAL',
        title: `[Exceção Crítica] Reclamação de cliente — impacto de retenção`,
        body: [
          `Cliente: ${who} | Motivo: ${params.reason}`,
          `Impacto: risco de perda de cliente recorrente; Lucas já acionado para tratativa imediata no WhatsApp.`,
          `Síntese: ${params.summary}`,
        ].join('\n'),
        metadata: {
          handoffId: params.handoffId,
          reason: params.reason,
          customerPhone: params.customerPhone,
        },
        createdAt: timestamp,
      });
      alerts.push(geisonAlert);
    }

    return alerts;
  }

  notifyYunesFailure(params: {
    customerPhone: string;
    clientOrderId: string;
    errorCode: string;
    errorMessage: string;
    attempts: number;
    now?: Date;
  }): InternalAlert[] {
    const timestamp = (params.now ?? new Date()).toISOString();

    const lucasAlert = this.governanceRepo.addAlert({
      recipient: 'lucas',
      category: 'YUNES_ERROR',
      severity: 'CRITICAL',
      title: `[Yunes] Falha ao registrar pedido ${params.clientOrderId}`,
      body: [
        `Erro: ${params.errorCode} após ${params.attempts} tentativa(s) — ${params.errorMessage}`,
        `Cliente ${params.customerPhone} recebeu fallback seguro e aguarda atendimento no balcão/WhatsApp.`,
        `Ação: conferir status do sistema Yunes/PDV e lançar comanda manualmente se necessário.`,
      ].join('\n'),
      metadata: { ...params },
      createdAt: timestamp,
    });

    const geisonAlert = this.governanceRepo.addAlert({
      recipient: 'geison',
      category: 'YUNES_ERROR',
      severity: 'CRITICAL',
      title: `[Alerta Executivo] Instabilidade no Yunes impediu pedido automático`,
      body: [
        `Pedido ${params.clientOrderId} não entrou automaticamente no PDV (${params.errorCode}).`,
        `Lucas notificado para lançamento manual e cliente acolhido sem perda da venda.`,
      ].join('\n'),
      metadata: { ...params },
      createdAt: timestamp,
    });

    return [lucasAlert, geisonAlert];
  }

  notifyMissingOperationalInfo(
    input: MissingOperationalInfoInput,
  ): InternalAlert {
    const timestamp = (input.now ?? new Date()).toISOString();
    return this.governanceRepo.addAlert({
      recipient: 'lucas',
      category: 'MISSING_INFO',
      severity: 'WARNING',
      title: `[Pendência Operacional] Falta informação de ${input.category}`,
      body: [
        `Detalhe: ${input.detail}`,
        input.customerQuery ? `Pergunta/pedido do cliente: "${input.customerQuery}"` : null,
        `Campo pendente: ${input.suggestedFieldMarker ?? '[PREENCHER]'}`,
        `Ação recomendada: confirmar dado oficial e aprovar atualização na governança.`,
      ]
        .filter(Boolean)
        .join('\n'),
      metadata: {
        category: input.category,
        customerQuery: input.customerQuery,
      },
      createdAt: timestamp,
    });
  }

  generateDailySummary(input: DailySummaryInput): DailySummaryDispatchResult {
    const timestamp = (input.now ?? new Date()).toISOString();
    const { metrics, dateLabel, missingInfoCount } = input;
    const resolutionPct =
      metrics.totalCustomerConversations > 0
        ? ((metrics.aiResolvedConversations / metrics.totalCustomerConversations) * 100).toFixed(1)
        : '0.0';
    const pendingSuggestionsCount = this.governanceRepo.listSuggestions('PENDING_APPROVAL').length;
    const handoffReasons = this.handoffRepo.countByReason();

    // Mensagem para Geison (Dono): executiva, curta, foco em receita, ticket e decisões
    const geisonAlert = this.governanceRepo.addAlert({
      recipient: 'geison',
      category: 'DAILY_SUMMARY',
      severity: 'INFO',
      title: `Resumo Executivo Minas Tchê — ${dateLabel}`,
      body: [
        `Faturamento estimado (retirada Stone): R$ ${metrics.estimatedRevenueBrl.toFixed(2)} (${metrics.ordersSubmitted} pedidos)`,
        `Ticket médio: R$ ${metrics.averageTicketBrl.toFixed(2)} (meta ref.: R$ ${this.config.referenceAverageTicketBrl.toFixed(2)})`,
        `Conversas atendidas: ${metrics.totalCustomerConversations} | Resolução IA: ${resolutionPct}% | Repasses: ${metrics.handoffCount}`,
        `Pendências para decisão: ${pendingSuggestionsCount} sugestão(ões) aguardando aprovação.`,
      ].join('\n'),
      metadata: {
        dateLabel,
        tone: 'EXECUTIVE',
        metrics,
        pendingSuggestionsCount,
      },
      createdAt: timestamp,
    });

    // Mensagem para Lucas (Gestor): operacional, detalhada, foco em fila, motivos de repasse e pendências
    const lucasAlert = this.governanceRepo.addAlert({
      recipient: 'lucas',
      category: 'DAILY_SUMMARY',
      severity: 'INFO',
      title: `Relatório Operacional do Turno — ${dateLabel}`,
      body: [
        `Fluxo de atendimento: ${metrics.totalInboundMessages} mensagens recebidas em ${metrics.totalCustomerConversations} conversas.`,
        `Pedidos na fila Yunes (retirada balcão / Stone): ${metrics.ordersSubmitted} | Tempo médio de resposta IA: ${metrics.averageResponseTimeMs.toFixed(0)} ms.`,
        `Repasses por motivo -> Reclamação (COMPLAINT): ${handoffReasons.COMPLAINT} | Fora do cardápio (OUT_OF_MENU): ${handoffReasons.OUT_OF_MENU} | Problema pedido (ORDER_ISSUE): ${handoffReasons.ORDER_ISSUE} | Pediu humano (REQUESTED_HUMAN): ${handoffReasons.REQUESTED_HUMAN}.`,
        `Coexistência WhatsApp Business App (ecos humanos): ${metrics.echoPausesCount} pausa(s) automática(s).`,
        `Ativo ético: ${metrics.outboundSentCount} enviada(s), ${metrics.outboundBlockedCount} bloqueada(s), ${metrics.optOutCount} opt-out(s).`,
        `Checklist operacional: ${missingInfoCount} pendência(s) [PREENCHER] sinalizada(s) | ${pendingSuggestionsCount} sugestão(ões) pendente(s) de aprovação.`,
      ].join('\n'),
      metadata: {
        dateLabel,
        tone: 'OPERATIONAL',
        metrics,
        handoffReasons,
        missingInfoCount,
        pendingSuggestionsCount,
      },
      createdAt: timestamp,
    });

    return { geisonAlert, lucasAlert };
  }

  /**
   * Registra uma sugestão de melhoria/mudança.
   * REGRA INEGOCIÁVEL: entra SEMPRE como PENDING_APPROVAL e NÃO altera o sistema.
   */
  proposeSuggestion(input: ProposeSuggestionInput): SuggestionItem {
    const timestamp = (input.now ?? new Date()).toISOString();
    const suggestion = this.governanceRepo.createSuggestion({
      category: input.category,
      title: input.title,
      description: input.description,
      proposedBy: input.proposedBy,
      proposedPatch: input.proposedPatch,
      createdAt: timestamp,
    });

    this.governanceRepo.addAlert({
      recipient: 'lucas',
      category: 'GOVERNANCE',
      severity: 'INFO',
      title: `[Governança] Nova sugestão aguardando aprovação (${suggestion.id})`,
      body: [
        `Título: ${suggestion.title}`,
        `Categoria: ${suggestion.category} | Status: ${suggestion.status}`,
        `Nenhuma alteração foi aplicada ainda; depende de aprovação explícita de Geison ou Lucas.`,
      ].join('\n'),
      metadata: { suggestionId: suggestion.id },
      createdAt: timestamp,
    });

    return suggestion;
  }

  /**
   * Aplica mudança operacional SOMENTE após aprovação explícita de Geison ou Lucas.
   */
  approveSuggestion(
    suggestionId: string,
    approver: InternalRecipient,
    now: Date = new Date(),
  ): SuggestionItem {
    if (approver !== 'geison' && approver !== 'lucas') {
      throw new Error(
        `GOVERNANCE_APPROVAL_REQUIRED: Aprovador inválido "${String(approver)}".`,
      );
    }

    const suggestion = this.governanceRepo.getSuggestion(suggestionId);
    if (!suggestion) {
      throw new Error(`Sugestão não encontrada: ${suggestionId}`);
    }

    if (suggestion.status !== 'PENDING_APPROVAL') {
      throw new Error(
        `Sugestão ${suggestionId} já foi revisada com status ${suggestion.status}.`,
      );
    }

    const reviewedAt = now.toISOString();
    suggestion.status = 'APPROVED';
    suggestion.reviewedBy = approver;
    suggestion.reviewedAt = reviewedAt;

    this.applyApprovedPatch(suggestion, reviewedAt);
    suggestion.appliedAt = reviewedAt;
    this.governanceRepo.updateSuggestion(suggestion);

    this.governanceRepo.addAlert({
      recipient: approver === 'geison' ? 'lucas' : 'geison',
      category: 'GOVERNANCE',
      severity: 'INFO',
      title: `[Governança] Sugestão ${suggestion.id} aprovada por ${approver}`,
      body: `Alteração "${suggestion.title}" foi aprovada por ${approver} e aplicada em ${reviewedAt}.`,
      metadata: { suggestionId: suggestion.id, approver },
      createdAt: reviewedAt,
    });

    return { ...suggestion };
  }

  rejectSuggestion(
    suggestionId: string,
    rejector: InternalRecipient,
    reason?: string,
    now: Date = new Date(),
  ): SuggestionItem {
    const suggestion = this.governanceRepo.getSuggestion(suggestionId);
    if (!suggestion) {
      throw new Error(`Sugestão não encontrada: ${suggestionId}`);
    }
    if (suggestion.status !== 'PENDING_APPROVAL') {
      throw new Error(
        `Sugestão ${suggestionId} já foi revisada com status ${suggestion.status}.`,
      );
    }

    suggestion.status = 'REJECTED';
    suggestion.reviewedBy = rejector;
    suggestion.reviewedAt = now.toISOString();
    suggestion.rejectionReason = reason;
    this.governanceRepo.updateSuggestion(suggestion);
    return { ...suggestion };
  }

  /**
   * Bloqueia qualquer tentativa de aplicar uma sugestão sem status APPROVED.
   */
  assertAndApplySuggestion(suggestionId: string): void {
    const suggestion = this.governanceRepo.getSuggestion(suggestionId);
    if (!suggestion) {
      throw new Error(`Sugestão não encontrada: ${suggestionId}`);
    }
    if (suggestion.status !== 'APPROVED') {
      throw new Error(
        `GOVERNANCE_APPROVAL_REQUIRED: Sugestão ${suggestionId} está com status ${suggestion.status} e não pode ser aplicada sem aprovação humana.`,
      );
    }
    if (!suggestion.appliedAt) {
      const nowIso = new Date().toISOString();
      this.applyApprovedPatch(suggestion, nowIso);
      suggestion.appliedAt = nowIso;
      this.governanceRepo.updateSuggestion(suggestion);
    }
  }

  private applyApprovedPatch(suggestion: SuggestionItem, appliedAt: string): void {
    const patch = suggestion.proposedPatch;
    switch (patch.kind) {
      case 'UPDATE_FLAVOR_PRICE': {
        const flavor = this.catalog.flavors.find((f) => f.id === patch.flavorId);
        if (!flavor) {
          throw new Error(`Sabor não encontrado para atualização: ${patch.flavorId}`);
        }
        flavor.priceLargeBrl = patch.newPriceLargeBrl;
        break;
      }
      case 'TOGGLE_FLAVOR_AVAILABILITY': {
        const flavor = this.catalog.flavors.find((f) => f.id === patch.flavorId);
        if (!flavor) {
          throw new Error(`Sabor não encontrado para disponibilidade: ${patch.flavorId}`);
        }
        flavor.available = patch.available;
        break;
      }
      case 'UPDATE_PREP_LEAD_MINUTES': {
        this.config.minPrepLeadMinutes = patch.newMinPrepLeadMinutes;
        break;
      }
      case 'ADD_RESPONSE_FAQ': {
        this.governanceRepo.setApprovedFaq(patch.topicKey, patch.responseText);
        break;
      }
      case 'PHASE2_PURCHASING_RECOMMENDATION': {
        this.governanceRepo.addApprovedPurchasingNote(
          patch.ingredientOrItem,
          patch.recommendedAction,
          appliedAt,
        );
        break;
      }
    }
  }
}
