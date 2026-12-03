import { z } from 'zod';
import { AssistantActionProposal } from '@/lib/ai/actions';
import { SafeDashboardContextSchema } from '@/lib/ai/context';
import { formatBRL, formatNumber, formatPercent } from '@/lib/formatters';
import { TabKey } from '@/types/dashboard';

export const AssistantRequestSchema = z.object({
  message: z.string().trim().min(1, 'Digite uma instrução para o assistente.').max(600),
  context: SafeDashboardContextSchema,
  simulateError: z.boolean().optional(),
});

export type AssistantRequest = z.infer<typeof AssistantRequestSchema>;

export type AssistantStreamEvent =
  | { type: 'meta'; providerName: string; mode: 'mock' | 'live' }
  | { type: 'delta'; text: string }
  | { type: 'action'; proposal: AssistantActionProposal }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface AssistantProvider {
  readonly id: string;
  readonly label: string;
  readonly mode: 'mock' | 'live';
  streamResponse(request: AssistantRequest): AsyncGenerator<AssistantStreamEvent>;
}

const TAB_NAMES: Record<TabKey, string> = {
  'visao-geral': 'Visão geral',
  inbound: 'Atendimento',
  pedidos: 'Pedidos',
  outbound: 'Reativação',
  repasses: 'Repasses',
  estoque: 'Estoque',
  evolucao: 'Evolução',
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function makeProposalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function buildPlan(request: AssistantRequest): {
  text: string;
  proposals: AssistantActionProposal[];
} {
  const { message, context } = request;
  const norm = normalizeText(message);

  // 1) SOMENTE-HUMANO: qualquer tentativa de aprovar/recusar/executar compra pela IA
  if (
    /(aprovar|aprove|comprar|compre|fechar pedido de compra|confirmar compra|recusar compra|recuse a compra|reprovar compra)/.test(
      norm
    )
  ) {
    const isRefusal = /(recusar|recuse|reprovar)/.test(norm);
    const pendingList = context.purchaseSuggestions.filter(
      (s) => s.governanceStatus === 'PENDING_APPROVAL'
    );
    const matched =
      pendingList.find((s) => norm.includes(normalizeText(s.itemName.split(' ')[0]))) ??
      pendingList[0] ??
      context.purchaseSuggestions[0];

    const itemDesc = matched
      ? `${matched.itemName} (${matched.adjustedQty} ${matched.unit}, estimado em ${formatBRL(
          matched.adjustedQty * matched.unitCostEstimate,
          2
        )})`
      : 'sugestões pendentes de estoque';

    return {
      text:
        `Não posso ${isRefusal ? 'recusar' : 'aprovar'} compras automaticamente. ` +
        `Pela regra inviolável da Minas Tchê, o agente apenas sugere — quem decide compras são exclusivamente o Geison ou o Lucas na aba Estoque.\n\n` +
        `Item identificado: ${itemDesc}. Use o atalho abaixo para revisar e decidir diretamente na tela de Estoque.`,
      proposals: [
        {
          id: makeProposalId('human-only'),
          action: isRefusal ? 'recusar_compra' : 'aprovar_compra',
          permission: 'somente-humano',
          title: isRefusal
            ? 'Recusa de compra bloqueada para a IA'
            : 'Aprovação de compra bloqueada para a IA',
          impactSummary: `O agente sugere, nunca compra. Apenas Geison ou Lucas podem ${
            isRefusal ? 'recusar' : 'aprovar'
          } ${itemDesc}.`,
          input: {
            suggestionId: matched?.id ?? 'pur-1',
            itemLabel: matched?.itemName ?? 'Insumo Fase 2',
          },
          policyReason:
            'Governança Fase 2 (0% autonomia de compra): requer clique explícito de Geison ou Lucas na aba Estoque.',
        },
      ],
    };
  }

  // 2) CONFIRMAR (HITL): ajustar quantidade de sugestão de compra (sem aprovar)
  if (/(ajustar|alterar|mudar).*(quantidade|qtd|mussarela|caixa|calabresa|compra)/.test(norm)) {
    const pending = context.purchaseSuggestions.filter(
      (s) => s.governanceStatus === 'PENDING_APPROVAL'
    );
    const target =
      pending.find((s) => norm.includes(normalizeText(s.itemName.split(' ')[0]))) ??
      pending.find((s) => norm.includes('caixa') && normalizeText(s.itemName).includes('caixa')) ??
      pending[0];

    if (!target) {
      return {
        text: 'Todas as sugestões de compra deste turno já foram decididas. Se quiser ajustar algum item, reabra primeiro a decisão na aba Estoque.',
        proposals: [
          {
            id: makeProposalId('auto-nav'),
            action: 'navegar_aba',
            permission: 'auto',
            title: 'Abrir aba Estoque',
            impactSummary: 'Visualizar sugestões de compra da Fase 2.',
            input: { tab: 'estoque' },
          },
        ],
      };
    }

    const numberMatch = message.match(/\b(\d{1,4})\b/);
    const nextQty = numberMatch ? Math.max(1, parseInt(numberMatch[1], 10)) : target.adjustedQty + 15;
    const prevCost = target.adjustedQty * target.unitCostEstimate;
    const nextCost = nextQty * target.unitCostEstimate;

    return {
      text:
        `Preparei a proposta de ajuste para **${target.itemName}**: de ${target.adjustedQty} ${target.unit} para **${nextQty} ${target.unit}** ` +
        `(custo estimado de ${formatBRL(prevCost, 2)} para ${formatBRL(nextCost, 2)}).\n\n` +
        `Esse ajuste altera apenas o rascunho da sugestão — a compra continua aguardando aprovação manual de Geison ou Lucas. Confirme abaixo se quiser aplicar.`,
      proposals: [
        {
          id: makeProposalId('confirm-qty'),
          action: 'ajustar_quantidade_compra',
          permission: 'confirmar',
          title: `Ajustar quantidade: ${target.itemName}`,
          impactSummary: `Alterar sugestão de ${target.adjustedQty} ${target.unit} para ${nextQty} ${target.unit} (${formatBRL(
            nextCost,
            2
          )}). Status permanece pendente de aprovação humana.`,
          input: {
            suggestionId: target.id,
            itemLabel: target.itemName,
            novaQuantidade: nextQty,
          },
        },
      ],
    };
  }

  // 3) CONFIRMAR (HITL): avançar pedido da fila de cozinha/retirada
  if (/(avancar|mover|enviar|colocar|marcar).*(pedido|forno|pronto|retirada|#?mt-?\d+)/.test(norm)) {
    const codeMatch = message.match(/#?MT-\d{4}/i);
    const requestedCode = codeMatch
      ? (codeMatch[0].startsWith('#') ? codeMatch[0] : `#${codeMatch[0]}`).toUpperCase()
      : null;

    const candidates = context.activeOrders.filter((o) => o.status !== 'retirado-pago');
    const target =
      (requestedCode ? candidates.find((o) => o.code.toUpperCase() === requestedCode) : null) ??
      candidates[0];

    if (!target) {
      return {
        text: 'Todos os pedidos da fila demonstrativa já foram retirados e pagos na maquininha Stone. Você pode simular um novo pedido WhatsApp na aba Pedidos.',
        proposals: [
          {
            id: makeProposalId('auto-nav'),
            action: 'navegar_aba',
            permission: 'auto',
            title: 'Abrir aba Pedidos',
            impactSummary: 'Visualizar fila da cozinha e retirada.',
            input: { tab: 'pedidos' },
          },
        ],
      };
    }

    const nextStageLabel =
      target.status === 'na-fila'
        ? 'No forno'
        : target.status === 'no-forno'
          ? 'Pronto para retirada (avisa cliente no WhatsApp)'
          : 'Retirado e pago na maquininha Stone (Crédito presencial)';

    return {
      text:
        `Encontrei o pedido **${target.code}** (retirada às ${target.pickupTime}, sincronizado na Yunes como ${target.yunesSyncId}). ` +
        `Por afetar o status da cozinha/cliente, esta ação exige sua confirmação explícita antes de sincronizar via YunesAdapter.`,
      proposals: [
        {
          id: makeProposalId('confirm-order'),
          action: 'avancar_pedido',
          permission: 'confirmar',
          title: `Avançar pedido ${target.code}`,
          impactSummary: `Mudar ${target.code} para "${nextStageLabel}" via YunesAdapter (100% retirada no balcão).`,
          input: {
            orderCode: target.code,
            ...(target.status === 'pronto' ? { stoneMethod: 'Crédito (Stone)' } : {}),
          },
        },
      ],
    };
  }

  // 4) CONFIRMAR (HITL): transformar repasse em regra IA
  if (/(regra|aprendizado|virar regra|transformar).*(repasse|#?rp-?\d+|ia)/.test(norm)) {
    const codeMatch = message.match(/#?RP-\d{3}/i);
    const requestedCode = codeMatch
      ? (codeMatch[0].startsWith('#') ? codeMatch[0] : `#${codeMatch[0]}`).toUpperCase()
      : null;

    const candidates = context.openHandoffs.filter((h) => h.hasRuleProposal && !h.convertedToRule);
    const target =
      (requestedCode ? candidates.find((h) => h.code.toUpperCase() === requestedCode) : null) ??
      candidates[0];

    if (!target) {
      return {
        text: 'Todos os repasses com sugestão de aprendizado já foram convertidos em regras da IA neste turno.',
        proposals: [],
      };
    }

    return {
      text:
        `O repasse **${target.code}** (motivo: ${target.reason}) tem um aprendizado pronto para virar regra permanente na IA e reduzir repasses futuros.\n\n` +
        `Como muda o comportamento do atendimento automático, confirme abaixo antes de aplicar.`,
      proposals: [
        {
          id: makeProposalId('confirm-rule'),
          action: 'converter_repasse_em_regra',
          permission: 'confirmar',
          title: `Converter ${target.code} em regra da IA`,
          impactSummary: `Adicionar regra aprendida a partir de ${target.code} (${target.reason}) e registrar auditoria no Pulso.`,
          input: { handoffCode: target.code },
        },
      ],
    };
  }

  // 5) CONFIRMAR (HITL): assumir e resolver repasse aberto
  if (/(resolver|assumir|encerrar|fechar).*(repasse|#?rp-?\d+)/.test(norm)) {
    const codeMatch = message.match(/#?RP-\d{3}/i);
    const requestedCode = codeMatch
      ? (codeMatch[0].startsWith('#') ? codeMatch[0] : `#${codeMatch[0]}`).toUpperCase()
      : null;

    const open = context.openHandoffs.filter((h) => h.status !== 'resolvido');
    const target =
      (requestedCode ? open.find((h) => h.code.toUpperCase() === requestedCode) : null) ?? open[0];

    if (!target) {
      return {
        text: 'Não há repasses abertos no momento — a fila de coexistência no WhatsApp está 100% limpa.',
        proposals: [],
      };
    }

    return {
      text:
        `O repasse **${target.code}** (${target.reason}, aguardando há ${target.waitMinutes} min) está aberto no mesmo número de WhatsApp da Minas Tchê.\n\n` +
        `Confirme abaixo para marcar como assumido e resolvido pela equipe no balcão.`,
      proposals: [
        {
          id: makeProposalId('confirm-handoff'),
          action: 'resolver_repasse',
          permission: 'confirmar',
          title: `Resolver repasse ${target.code}`,
          impactSummary: `Marcar ${target.code} (${target.reason}) como resolvido na coexistência do mesmo número.`,
          input: { handoffCode: target.code },
        },
      ],
    };
  }

  // 6) AUTO: regras da casa (delivery / Pix / pagamento online)
  if (/(delivery|entreg|motoboy|link de pagamento|pix online)/.test(norm)) {
    return {
      text:
        `Regra operacional inviolável da Minas Tchê: **0% delivery** — todos os pedidos são **100% retirada no balcão** em Uberlândia, ` +
        `com **pagamento exclusivamente presencial na maquininha Stone** ao retirar (nunca enviamos link de pagamento online pelo WhatsApp).`,
      proposals: [
        {
          id: makeProposalId('auto-stone'),
          action: 'abrir_drawer_integracao',
          permission: 'auto',
          title: 'Abrir regras da maquininha Stone',
          impactSummary: 'Exibe o painel lateral com o fluxo presencial de balcão.',
          input: { drawer: 'stone' },
        },
      ],
    };
  }

  // 7) AUTO: abrir drawers Yunes / Stone / Checklist
  if (/(yunes|stone|checklist|o que falta|preencher)/.test(norm) && /(abrir|ver|mostrar|status|checar)/.test(norm)) {
    const drawer = norm.includes('stone')
      ? 'stone'
      : norm.includes('checklist') || norm.includes('preencher') || norm.includes('falta')
        ? 'checklist'
        : 'yunes';
    return {
      text: `Abri o painel lateral de **${
        drawer === 'yunes'
          ? 'Integração Yunes (adapter mock)'
          : drawer === 'stone'
            ? 'Pagamento presencial Stone'
            : 'Checklist de implantação'
      }** para consulta imediata.`,
      proposals: [
        {
          id: makeProposalId('auto-drawer'),
          action: 'abrir_drawer_integracao',
          permission: 'auto',
          title: `Abrir painel ${drawer.toUpperCase()}`,
          impactSummary: 'Ação de leitura executada automaticamente.',
          input: { drawer },
        },
      ],
    };
  }

  // 8) AUTO: trocar período (sexta / semana / 30 dias)
  if (/(periodo|cenario|trocar para|mudar para|ver|mostrar).*(30 dias|mes|semana|sexta)/.test(norm)) {
    const periodo =
      norm.includes('30') || norm.includes('mes')
        ? 'mes'
        : norm.includes('semana')
          ? 'semana'
          : 'sexta';
    const label = periodo === 'mes' ? '30 dias' : periodo === 'semana' ? 'Semana' : 'Sexta (pico)';
    return {
      text: `Período atualizado automaticamente para **${label}** e refletido na URL (\`?periodo=${periodo}\`).`,
      proposals: [
        {
          id: makeProposalId('auto-period'),
          action: 'trocar_periodo',
          permission: 'auto',
          title: `Trocar período para ${label}`,
          impactSummary: `Recalcula indicadores e gráficos para ${label}.`,
          input: { periodo },
        },
      ],
    };
  }

  // 9) AUTO: filtrar listas específicas
  if (/(filtrar|filtro|mostrar apenas|so os|somente os)/.test(norm)) {
    if (norm.includes('fefo') || norm.includes('venc') || norm.includes('lote')) {
      const valor = norm.includes('atencao') ? 'atencao' : norm.includes('ok') ? 'ok' : 'critico';
      return {
        text: `Apliquei o filtro FEFO **${valor}** na aba Estoque para destacar os lotes que exigem uso imediato na cozinha.`,
        proposals: [
          {
            id: makeProposalId('auto-filter'),
            action: 'filtrar_lista',
            permission: 'auto',
            title: `Filtrar FEFO: ${valor}`,
            impactSummary: 'Navega para Estoque e filtra lotes por urgência de vencimento.',
            input: { alvo: 'fefo', valor },
          },
        ],
      };
    }

    if (norm.includes('forno') || norm.includes('pronto') || norm.includes('fila') || norm.includes('pedido')) {
      const valor = norm.includes('forno')
        ? 'no-forno'
        : norm.includes('pronto')
          ? 'pronto'
          : norm.includes('pago') || norm.includes('stone')
            ? 'retirado-pago'
            : 'na-fila';
      return {
        text: `Filtrei a fila de pedidos para **${valor}** na aba Pedidos.`,
        proposals: [
          {
            id: makeProposalId('auto-filter'),
            action: 'filtrar_lista',
            permission: 'auto',
            title: `Filtrar pedidos: ${valor}`,
            impactSummary: 'Exibe apenas pedidos no estágio solicitado.',
            input: { alvo: 'pedidos', valor },
          },
        ],
      };
    }

    if (norm.includes('repasse') || norm.includes('aguardando')) {
      return {
        text: 'Filtrei a fila de repasses para exibir apenas os atendimentos **aguardando balcão** no mesmo número.',
        proposals: [
          {
            id: makeProposalId('auto-filter'),
            action: 'filtrar_lista',
            permission: 'auto',
            title: 'Filtrar repasses aguardando',
            impactSummary: 'Navega para Repasses e mostra casos ainda em aberto.',
            input: { alvo: 'repasses', valor: 'aguardando' },
          },
        ],
      };
    }

    if (norm.includes('alerta') || norm.includes('critico')) {
      return {
        text: 'Filtrei a Central de alertas na Visão geral para mostrar apenas itens **críticos**.',
        proposals: [
          {
            id: makeProposalId('auto-filter'),
            action: 'filtrar_lista',
            permission: 'auto',
            title: 'Filtrar alertas críticos',
            impactSummary: 'Destaca alertas críticos na Visão geral.',
            input: { alvo: 'alertas', valor: 'critico' },
          },
        ],
      };
    }
  }

  // 10) AUTO: navegar para outra aba
  if (/(ir para|abrir|mostrar|ver aba|navegar)/.test(norm)) {
    let targetTab: TabKey | null = null;
    if (norm.includes('estoque') || norm.includes('compra') || norm.includes('fefo')) targetTab = 'estoque';
    else if (norm.includes('pedido') || norm.includes('cozinha') || norm.includes('fila')) targetTab = 'pedidos';
    else if (norm.includes('repasse') || norm.includes('humano')) targetTab = 'repasses';
    else if (norm.includes('reativacao') || norm.includes('outbound')) targetTab = 'outbound';
    else if (norm.includes('atendimento') || norm.includes('inbound')) targetTab = 'inbound';
    else if (norm.includes('evolucao') || norm.includes('fase') || norm.includes('simulador')) targetTab = 'evolucao';
    else if (norm.includes('visao') || norm.includes('geral') || norm.includes('inicio')) targetTab = 'visao-geral';

    if (targetTab) {
      return {
        text: `Abri a aba **${TAB_NAMES[targetTab]}** e sincronizei a URL (\`?aba=${targetTab}\`).`,
        proposals: [
          {
            id: makeProposalId('auto-nav'),
            action: 'navegar_aba',
            permission: 'auto',
            title: `Ir para ${TAB_NAMES[targetTab]}`,
            impactSummary: `Navegação automática para a aba ${TAB_NAMES[targetTab]}.`,
            input: { tab: targetTab },
          },
        ],
      };
    }
  }

  // 11) AUTO: resumo da tela atual / indicadores
  const pendingPurchases = context.purchaseSuggestions.filter(
    (p) => p.governanceStatus === 'PENDING_APPROVAL'
  );
  const pendingValue = pendingPurchases.reduce(
    (acc, item) => acc + item.adjustedQty * item.unitCostEstimate,
    0
  );
  const openHandoffs = context.openHandoffs.filter((h) => h.status === 'aguardando');
  const activeOrders = context.activeOrders.filter((o) => o.status !== 'retirado-pago');
  const criticalLots = context.criticalFefoLots.filter((l) => l.urgency === 'critico');

  return {
    text:
      `Resumo da tela **${TAB_NAMES[context.activeTab]}** (${context.scenarioLabel}) — gerado sem dados pessoais:\n\n` +
      `• **Operação WhatsApp:** ${formatNumber(context.kpis.inboundContacts)} contatos, resposta média em **${context.kpis.avgResponseSeconds}s** (p90 ${context.kpis.p90ResponseSeconds}s) e **${formatPercent(context.kpis.aiResolutionRate)}** resolvido pela IA.\n` +
      `• **Retirada e Stone:** ${formatNumber(context.kpis.pickupOrders)} pedidos (${formatBRL(context.kpis.revenueBrl)}, ticket médio ${formatBRL(context.kpis.avgTicketBrl, 2)}), com ${activeOrders.length} pedidos em andamento na fila demo.\n` +
      `• **Pendências imediatas:** ${openHandoffs.length} repasse(s) aguardando balcão, ${criticalLots.length} lote(s) FEFO crítico(s) e ${pendingPurchases.length} sugestão(ões) de compra (${formatBRL(pendingValue, 2)}) aguardando aprovação exclusiva de Geison ou Lucas.`,
    proposals: [
      {
        id: makeProposalId('auto-summary'),
        action: 'resumir_tela',
        permission: 'auto',
        title: `Resumo consolidado de ${TAB_NAMES[context.activeTab]}`,
        impactSummary: 'Leitura sem alteração de estado e sem PII.',
        input: { foco: 'executivo' },
      },
    ],
  };
}

function splitIntoChunks(text: string): string[] {
  const words = text.split(/(\s+)/);
  const chunks: string[] = [];
  let buffer = '';
  for (const part of words) {
    buffer += part;
    if (buffer.length >= 24) {
      chunks.push(buffer);
      buffer = '';
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}

export class MockAssistantProvider implements AssistantProvider {
  readonly id = 'mock-minas-tche';
  readonly label = 'Assistente Mock Minas Tchê (sem chave externa)';
  readonly mode = 'mock' as const;

  async *streamResponse(request: AssistantRequest): AsyncGenerator<AssistantStreamEvent> {
    yield { type: 'meta', providerName: this.label, mode: this.mode };

    const plan = buildPlan(request);
    const chunks = splitIntoChunks(plan.text);

    for (const chunk of chunks) {
      await new Promise((resolve) => setTimeout(resolve, 18));
      yield { type: 'delta', text: chunk };
    }

    for (const proposal of plan.proposals) {
      yield { type: 'action', proposal };
    }

    yield { type: 'done' };
  }
}

export const mockAssistantProvider = new MockAssistantProvider();

/**
 * Resolve o provedor configurado por variável de ambiente.
 * Sem provedor real configurado (ou sem credenciais), cai automaticamente no MockAssistantProvider.
 * Nenhuma chave de API fica armazenada neste repositório.
 */
export function resolveAssistantProvider(): AssistantProvider {
  const configured = process.env.ASSISTANT_PROVIDER?.trim().toLowerCase();
  if (!configured || configured === 'mock') {
    return mockAssistantProvider;
  }
  // Provedores reais (OpenAI, Anthropic, Gemini) entram aqui plugando a interface AssistantProvider
  // quando o cliente autorizar e as variáveis de ambiente forem configuradas no servidor.
  return mockAssistantProvider;
}
