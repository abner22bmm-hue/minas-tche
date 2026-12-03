'use client';

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  FEFO_BATCHES,
  INITIAL_HANDOFFS,
  INITIAL_PICKUP_ORDERS,
  INITIAL_PULSE_EVENTS,
  INITIAL_PURCHASE_SUGGESTIONS,
  SCENARIO_DATASETS,
  SMART_ALERTS,
} from '@/data/minasTcheData';
import {
  AlertSeverity,
  FefoUrgency,
  HandoffStatus,
  HumanHandoff,
  OperationPulseEvent,
  OrderStatus,
  PickupOrder,
  PurchaseSuggestion,
  ScenarioDataset,
  ScenarioKey,
  SmartAlert,
  StonePaymentMethod,
  TabKey,
} from '@/types/dashboard';
import { DrawerType } from '@/components/IntegrationDrawers';
import { yunesMockAdapter } from '@/lib/adapters/yunes';
import {
  DashboardFilters,
  FilterTarget,
  OperationOrigin,
  OperationResult,
} from '@/lib/operations/types';
import {
  AI_ACTION_REGISTRY,
  AssistantActionProposal,
  validateActionInput,
} from '@/lib/ai/actions';
import { buildSafeDashboardContext, SafeDashboardContext } from '@/lib/ai/context';

const VALID_TABS: readonly TabKey[] = [
  'visao-geral',
  'inbound',
  'pedidos',
  'outbound',
  'repasses',
  'estoque',
  'evolucao',
];

const VALID_SCENARIOS: readonly ScenarioKey[] = ['sexta', 'semana', 'mes'];

const SIMULATED_CUSTOMERS = [
  {
    name: 'Gustavo Henrique',
    phone: '(34) 9****-6219',
    flavor: '1/2 Pepperoni, 1/2 Portuguesa • borda catupiry',
    price: 88,
  },
  {
    name: 'Beatriz Martins',
    phone: '(34) 9****-3044',
    flavor: '1/2 Frango c/ Catupiry, 1/2 Quatro Queijos • sem orégano',
    price: 84,
  },
  {
    name: 'Lucas Prado',
    phone: '(34) 9****-9912',
    flavor: 'Combo Família Balcão + Refrigerante 2L',
    price: 98,
  },
];

function parseTabParam(raw: string | null): TabKey {
  if (raw && (VALID_TABS as readonly string[]).includes(raw)) {
    return raw as TabKey;
  }
  return 'visao-geral';
}

function parseScenarioParam(raw: string | null): ScenarioKey {
  if (raw && (VALID_SCENARIOS as readonly string[]).includes(raw)) {
    return raw as ScenarioKey;
  }
  return 'sexta';
}

function nowTimeString(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

interface OperationsContextValue {
  activeTab: TabKey;
  scenarioKey: ScenarioKey;
  scenario: ScenarioDataset;
  openDrawer: DrawerType;
  assistantOpen: boolean;
  orders: PickupOrder[];
  handoffs: HumanHandoff[];
  purchaseSuggestions: PurchaseSuggestion[];
  pulseEvents: OperationPulseEvent[];
  alerts: SmartAlert[];
  filters: DashboardFilters;
  activeOrdersCount: number;
  stoneCollectedCount: number;
  openHandoffsCount: number;
  pendingPurchasesCount: number;
  latestOrderCode: string;
  setOpenDrawer: (drawer: DrawerType, origin?: OperationOrigin) => void;
  setAssistantOpen: React.Dispatch<React.SetStateAction<boolean>>;
  navigateTab: (tab: TabKey, origin?: OperationOrigin) => OperationResult;
  changeScenario: (nextScenario: ScenarioKey, origin?: OperationOrigin) => OperationResult;
  setAlertFilter: (value: 'todos' | AlertSeverity, origin?: OperationOrigin) => void;
  setOrdersFilter: (value: 'todos' | OrderStatus, origin?: OperationOrigin) => void;
  setHandoffsFilter: (value: 'todos' | HandoffStatus, origin?: OperationOrigin) => void;
  setFefoFilter: (value: 'todos' | FefoUrgency, origin?: OperationOrigin) => void;
  applyListFilter: (
    target: FilterTarget,
    value: string,
    origin?: OperationOrigin
  ) => OperationResult;
  advanceOrder: (
    orderIdOrCode: string,
    stoneMethod?: StonePaymentMethod,
    origin?: OperationOrigin
  ) => Promise<OperationResult>;
  simulateIncomingOrder: () => Promise<void>;
  resetOrdersDemo: () => void;
  resolveHandoff: (handoffIdOrCode: string, origin?: OperationOrigin) => OperationResult;
  convertHandoffToRule: (handoffIdOrCode: string, origin?: OperationOrigin) => OperationResult;
  adjustPurchaseQuantity: (
    suggestionId: string,
    nextQty: number,
    origin?: OperationOrigin
  ) => OperationResult;
  decidePurchase: (
    suggestionId: string,
    status: 'aprovado-geison' | 'aprovado-lucas' | 'recusado',
    origin?: OperationOrigin
  ) => OperationResult;
  resetPurchaseDecision: (suggestionId: string) => void;
  buildSafeContext: () => SafeDashboardContext;
  executeAiAction: (
    proposal: AssistantActionProposal,
    confirmedBy?: string
  ) => Promise<OperationResult>;
}

const OperationsContext = createContext<OperationsContextValue | null>(null);

export function OperationsProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeTab = parseTabParam(searchParams.get('aba'));
  const scenarioKey = parseScenarioParam(searchParams.get('periodo'));
  const scenario = SCENARIO_DATASETS[scenarioKey];

  const [openDrawerState, setOpenDrawerState] = useState<DrawerType>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);

  const [orders, setOrders] = useState<PickupOrder[]>(INITIAL_PICKUP_ORDERS);
  const [simCounter, setSimCounter] = useState(0);
  const [handoffs, setHandoffs] = useState<HumanHandoff[]>(INITIAL_HANDOFFS);
  const [purchaseSuggestions, setPurchaseSuggestions] = useState<PurchaseSuggestion[]>(
    INITIAL_PURCHASE_SUGGESTIONS
  );
  const [pulseEvents, setPulseEvents] = useState<OperationPulseEvent[]>(INITIAL_PULSE_EVENTS);

  const [filters, setFilters] = useState<DashboardFilters>({
    alertas: 'todos',
    pedidos: 'todos',
    repasses: 'todos',
    fefo: 'todos',
  });

  const updateUrlParams = useCallback(
    (updates: { aba?: TabKey; periodo?: ScenarioKey }) => {
      const next = new URLSearchParams(searchParams.toString());
      if (updates.aba) next.set('aba', updates.aba);
      if (updates.periodo) next.set('periodo', updates.periodo);
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const appendPulseEvent = useCallback(
    (event: Omit<OperationPulseEvent, 'id' | 'time'>, origin?: OperationOrigin) => {
      const isAi = origin?.actor === 'ia';
      setPulseEvents((prev) => [
        {
          ...event,
          id: `pls-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          time: nowTimeString(),
          isAiAction: isAi || event.isAiAction,
          confirmedBy: isAi ? origin?.confirmedBy : event.confirmedBy,
        },
        ...prev.slice(0, 19),
      ]);
    },
    []
  );

  const navigateTab = useCallback(
    (tab: TabKey, origin?: OperationOrigin): OperationResult => {
      updateUrlParams({ aba: tab });
      if (origin?.actor === 'ia') {
        appendPulseEvent(
          {
            category: 'governanca',
            title: `Assistente navegou para a aba "${tab}"`,
            detail: `URL atualizada (?aba=${tab}) sem alteração de dados operacionais.`,
            metaTag: 'Auto · Navegação',
          },
          { ...origin, confirmedBy: origin.confirmedBy ?? 'Automático (leitura)' }
        );
      }
      return { ok: true, message: `Aba alterada para ${tab}.` };
    },
    [appendPulseEvent, updateUrlParams]
  );

  const changeScenario = useCallback(
    (nextScenario: ScenarioKey, origin?: OperationOrigin): OperationResult => {
      updateUrlParams({ periodo: nextScenario });
      const label = SCENARIO_DATASETS[nextScenario].shortLabel;
      if (origin?.actor === 'ia') {
        appendPulseEvent(
          {
            category: 'governanca',
            title: `Período alterado para ${label}`,
            detail: `Recorte atualizado (?periodo=${nextScenario}) via assistente do painel.`,
            metaTag: 'Auto · Período',
          },
          { ...origin, confirmedBy: origin.confirmedBy ?? 'Automático (leitura)' }
        );
      }
      return { ok: true, message: `Período alterado para ${label}.` };
    },
    [appendPulseEvent, updateUrlParams]
  );

  const setOpenDrawer = useCallback(
    (drawer: DrawerType, origin?: OperationOrigin) => {
      setOpenDrawerState(drawer);
      if (drawer && origin?.actor === 'ia') {
        appendPulseEvent(
          {
            category: drawer === 'stone' ? 'stone' : drawer === 'yunes' ? 'yunes' : 'governanca',
            title: `Assistente abriu o painel ${drawer.toUpperCase()}`,
            detail: 'Consulta técnica somente leitura sem disparo externo.',
            metaTag: 'Auto · Consulta',
          },
          { ...origin, confirmedBy: origin.confirmedBy ?? 'Automático (leitura)' }
        );
      }
    },
    [appendPulseEvent]
  );

  const setAlertFilter = useCallback((value: 'todos' | AlertSeverity) => {
    setFilters((prev) => ({ ...prev, alertas: value }));
  }, []);

  const setOrdersFilter = useCallback((value: 'todos' | OrderStatus) => {
    setFilters((prev) => ({ ...prev, pedidos: value }));
  }, []);

  const setHandoffsFilter = useCallback((value: 'todos' | HandoffStatus) => {
    setFilters((prev) => ({ ...prev, repasses: value }));
  }, []);

  const setFefoFilter = useCallback((value: 'todos' | FefoUrgency) => {
    setFilters((prev) => ({ ...prev, fefo: value }));
  }, []);

  const applyListFilter = useCallback(
    (target: FilterTarget, value: string, origin?: OperationOrigin): OperationResult => {
      if (target === 'alertas') {
        const valid: Array<'todos' | AlertSeverity> = [
          'todos',
          'critico',
          'atencao',
          'acao-aprovacao',
        ];
        const nextVal = valid.includes(value as 'todos' | AlertSeverity)
          ? (value as 'todos' | AlertSeverity)
          : 'todos';
        setFilters((prev) => ({ ...prev, alertas: nextVal }));
        updateUrlParams({ aba: 'visao-geral' });
      } else if (target === 'pedidos') {
        const valid: Array<'todos' | OrderStatus> = [
          'todos',
          'na-fila',
          'no-forno',
          'pronto',
          'retirado-pago',
        ];
        const nextVal = valid.includes(value as 'todos' | OrderStatus)
          ? (value as 'todos' | OrderStatus)
          : 'todos';
        setFilters((prev) => ({ ...prev, pedidos: nextVal }));
        updateUrlParams({ aba: 'pedidos' });
      } else if (target === 'repasses') {
        const valid: Array<'todos' | HandoffStatus> = [
          'todos',
          'aguardando',
          'em-atendimento',
          'resolvido',
        ];
        const nextVal = valid.includes(value as 'todos' | HandoffStatus)
          ? (value as 'todos' | HandoffStatus)
          : 'todos';
        setFilters((prev) => ({ ...prev, repasses: nextVal }));
        updateUrlParams({ aba: 'repasses' });
      } else if (target === 'fefo') {
        const valid: Array<'todos' | FefoUrgency> = ['todos', 'critico', 'atencao', 'ok'];
        const nextVal = valid.includes(value as 'todos' | FefoUrgency)
          ? (value as 'todos' | FefoUrgency)
          : 'todos';
        setFilters((prev) => ({ ...prev, fefo: nextVal }));
        updateUrlParams({ aba: 'estoque' });
      }

      if (origin?.actor === 'ia') {
        appendPulseEvent(
          {
            category: 'governanca',
            title: `Filtro "${value}" aplicado em ${target}`,
            detail: 'Filtro visual acionado automaticamente pelo assistente.',
            metaTag: 'Auto · Filtro',
          },
          { ...origin, confirmedBy: origin.confirmedBy ?? 'Automático (leitura)' }
        );
      }

      return { ok: true, message: `Filtro ${value} aplicado em ${target}.` };
    },
    [appendPulseEvent, updateUrlParams]
  );

  const advanceOrder = useCallback(
    async (
      orderIdOrCode: string,
      stoneMethod?: StonePaymentMethod,
      origin?: OperationOrigin
    ): Promise<OperationResult> => {
      const normalized = orderIdOrCode.trim().toUpperCase();
      const target = orders.find(
        (o) => o.id === orderIdOrCode || o.code.toUpperCase() === normalized
      );
      if (!target) {
        return { ok: false, message: `Pedido ${orderIdOrCode} não encontrado na fila.` };
      }
      if (target.status === 'retirado-pago') {
        return {
          ok: false,
          message: `Pedido ${target.code} já foi retirado e pago na maquininha Stone.`,
        };
      }

      const nextMap: Record<OrderStatus, OrderStatus> = {
        'na-fila': 'no-forno',
        'no-forno': 'pronto',
        pronto: 'retirado-pago',
        'retirado-pago': 'retirado-pago',
      };
      const nextStatus = nextMap[target.status];
      const chosenStone = stoneMethod ?? (nextStatus === 'retirado-pago' ? 'Crédito (Stone)' : undefined);

      await yunesMockAdapter.syncOrderStatus(target.yunesSyncId, nextStatus);

      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== target.id) return o;
          return {
            ...o,
            status: nextStatus,
            stoneMethod: chosenStone ?? o.stoneMethod,
            notes:
              nextStatus === 'no-forno'
                ? 'No forno a lenha agora • Aviso automático preparado'
                : nextStatus === 'pronto'
                  ? 'Cliente avisado no WhatsApp para retirar no balcão'
                  : `Retirado no balcão • Pago em ${chosenStone ?? 'Maquininha Stone'}`,
          };
        })
      );

      appendPulseEvent(
        {
          category: nextStatus === 'retirado-pago' ? 'stone' : 'yunes',
          title:
            nextStatus === 'no-forno'
              ? `Pedido ${target.code} entrou no forno`
              : nextStatus === 'pronto'
                ? `Pedido ${target.code} pronto para retirada`
                : `Pedido ${target.code} retirado e pago (${chosenStone ?? 'Stone'})`,
          detail: `Sincronizado via YunesAdapter (${target.yunesSyncId}) • 100% retirada balcão`,
          metaTag:
            origin?.actor === 'ia'
              ? 'Confirmado · Cozinha'
              : nextStatus === 'retirado-pago'
                ? 'Stone balcão'
                : 'Status cozinha',
        },
        origin
      );

      return {
        ok: true,
        message: `Pedido ${target.code} atualizado para "${nextStatus}" via YunesAdapter.`,
      };
    },
    [appendPulseEvent, orders]
  );

  const simulateIncomingOrder = useCallback(async () => {
    const template = SIMULATED_CUSTOMERS[simCounter % SIMULATED_CUSTOMERS.length];
    const nextCodeNum = 4822 + simCounter;
    const nextSyncNum = 9022 + simCounter;
    setSimCounter((c) => c + 1);

    const newOrder: PickupOrder = {
      id: `ord-sim-${nextCodeNum}`,
      code: `#MT-${nextCodeNum}`,
      customerName: template.name,
      customerPhoneMasked: template.phone,
      items: [
        {
          id: `item-sim-${nextCodeNum}`,
          name: 'Pizza Grande Retirada',
          details: template.flavor,
          quantity: 1,
          unitPrice: template.price,
          needsFill: true,
        },
      ],
      totalAmount: template.price,
      pickupTime: '20:40',
      elapsedMinutes: 1,
      status: 'na-fila',
      yunesSyncId: `YN-${nextSyncNum}`,
      yunesLatencyMs: 37,
      notes: 'Novo pedido simulado via WhatsApp IA • Pagamento na Stone ao retirar',
      sourceChannel: 'WhatsApp IA',
      needsFill: true,
    };

    const res = await yunesMockAdapter.pushPickupOrder(newOrder);
    setOrders((prev) => [{ ...newOrder, yunesLatencyMs: res.latencyMs }, ...prev]);

    appendPulseEvent({
      category: 'yunes',
      title: `Novo pedido ${newOrder.code} enviado via YunesAdapter`,
      detail: `${newOrder.customerName} • ${template.flavor} • Retirada 20:40`,
      metaTag: `Mock ${res.latencyMs}ms`,
    });
  }, [appendPulseEvent, simCounter]);

  const resetOrdersDemo = useCallback(() => {
    setOrders(INITIAL_PICKUP_ORDERS);
    setSimCounter(0);
  }, []);

  const resolveHandoff = useCallback(
    (handoffIdOrCode: string, origin?: OperationOrigin): OperationResult => {
      const normalized = handoffIdOrCode.trim().toUpperCase();
      const target = handoffs.find(
        (h) => h.id === handoffIdOrCode || h.code.toUpperCase() === normalized
      );
      if (!target) {
        return { ok: false, message: `Repasse ${handoffIdOrCode} não encontrado.` };
      }

      const assignedLabel = origin?.confirmedBy
        ? `${origin.confirmedBy} (mesmo WhatsApp)`
        : 'Lucas (mesmo WhatsApp)';

      setHandoffs((prev) =>
        prev.map((h) =>
          h.id === target.id ? { ...h, status: 'resolvido', assignedTo: assignedLabel } : h
        )
      );

      appendPulseEvent(
        {
          category: 'repasse',
          title: `Repasse ${target.code} resolvido no balcão`,
          detail: `Motivo: ${target.reason} • Atendido no mesmo número oficial`,
          metaTag: origin?.actor === 'ia' ? 'Confirmado · Repasse' : 'Coexistência Meta',
        },
        origin
      );

      return { ok: true, message: `Repasse ${target.code} marcado como resolvido.` };
    },
    [appendPulseEvent, handoffs]
  );

  const convertHandoffToRule = useCallback(
    (handoffIdOrCode: string, origin?: OperationOrigin): OperationResult => {
      const normalized = handoffIdOrCode.trim().toUpperCase();
      const target = handoffs.find(
        (h) => h.id === handoffIdOrCode || h.code.toUpperCase() === normalized
      );
      if (!target) {
        return { ok: false, message: `Repasse ${handoffIdOrCode} não encontrado.` };
      }

      setHandoffs((prev) =>
        prev.map((h) => (h.id === target.id ? { ...h, convertedToRule: true } : h))
      );

      appendPulseEvent(
        {
          category: 'governanca',
          title: `Novo aprendizado adicionado à IA (${target.code})`,
          detail: target.learnedRuleProposal ?? 'Regra incorporada para reduzir repasses.',
          metaTag: origin?.actor === 'ia' ? 'Confirmado · Regra IA' : 'Evolução IA',
        },
        origin
      );

      return { ok: true, message: `Regra do repasse ${target.code} incorporada à IA.` };
    },
    [appendPulseEvent, handoffs]
  );

  const adjustPurchaseQuantity = useCallback(
    (suggestionId: string, nextQty: number, origin?: OperationOrigin): OperationResult => {
      const target = purchaseSuggestions.find((p) => p.id === suggestionId);
      if (!target) {
        return { ok: false, message: `Sugestão de compra ${suggestionId} não encontrada.` };
      }
      if (target.status !== 'pendente') {
        return {
          ok: false,
          message: `Sugestão ${target.itemName} já foi decidida (${target.status}).`,
        };
      }
      const safeQty = Math.max(1, Math.round(nextQty));
      setPurchaseSuggestions((prev) =>
        prev.map((p) => (p.id === target.id ? { ...p, adjustedQty: safeQty } : p))
      );

      if (origin?.actor === 'ia') {
        appendPulseEvent(
          {
            category: 'governanca',
            title: `Quantidade sugerida ajustada: ${target.itemName}`,
            detail: `Alterado de ${target.adjustedQty} para ${safeQty} ${target.unit}. Aguarda aprovação manual de Geison ou Lucas.`,
            metaTag: 'Confirmado · Estoque',
          },
          origin
        );
      }

      return {
        ok: true,
        message: `Quantidade de ${target.itemName} ajustada para ${safeQty} ${target.unit} (aguardando aprovação manual).`,
      };
    },
    [appendPulseEvent, purchaseSuggestions]
  );

  const decidePurchase = useCallback(
    (
      suggestionId: string,
      status: 'aprovado-geison' | 'aprovado-lucas' | 'recusado',
      origin?: OperationOrigin
    ): OperationResult => {
      // TRAVA INEGOCIÁVEL: IA NUNCA aprova nem recusa compras.
      if (origin?.actor === 'ia') {
        appendPulseEvent(
          {
            category: 'governanca',
            title: 'Tentativa bloqueada: aprovação/recusa de compra via IA',
            detail:
              'Regra inviolável Fase 2: o agente sugere, nunca compra. Aprovação exclusiva de Geison ou Lucas na aba Estoque.',
            metaTag: 'Bloqueio · Somente humano',
          },
          { actor: 'ia', confirmedBy: 'Bloqueado pela política' }
        );
        return {
          ok: false,
          blocked: true,
          message:
            'Ação bloqueada: o agente sugere, nunca compra. Apenas Geison ou Lucas podem aprovar ou recusar na aba Estoque.',
        };
      }

      const target = purchaseSuggestions.find((p) => p.id === suggestionId);
      const decidedAt = nowTimeString().slice(0, 5);
      setPurchaseSuggestions((prev) =>
        prev.map((p) => (p.id === suggestionId ? { ...p, status, decidedAt } : p))
      );

      if (target) {
        const actor =
          status === 'aprovado-geison'
            ? 'Geison aprovou compra'
            : status === 'aprovado-lucas'
              ? 'Lucas aprovou compra'
              : 'Compra recusada pela gestão';
        appendPulseEvent({
          category: 'governanca',
          title: `${actor}: ${target.itemName}`,
          detail: `${target.adjustedQty} ${target.unit} • ${target.supplierMock}`,
          metaTag: 'Fase 2 aprovação',
        });
      }

      return { ok: true, message: 'Decisão humana de compra registrada.' };
    },
    [appendPulseEvent, purchaseSuggestions]
  );

  const resetPurchaseDecision = useCallback((suggestionId: string) => {
    setPurchaseSuggestions((prev) =>
      prev.map((p) =>
        p.id === suggestionId ? { ...p, status: 'pendente', decidedAt: undefined } : p
      )
    );
  }, []);

  const buildSafeContext = useCallback(() => {
    return buildSafeDashboardContext({
      activeTab,
      scenarioKey,
      scenario,
      filters,
      orders,
      handoffs,
      purchaseSuggestions,
      fefoBatches: FEFO_BATCHES,
    });
  }, [activeTab, filters, handoffs, orders, purchaseSuggestions, scenario, scenarioKey]);

  const executeAiAction = useCallback(
    async (
      proposal: AssistantActionProposal,
      confirmedBy?: string
    ): Promise<OperationResult> => {
      const def = AI_ACTION_REGISTRY[proposal.action];
      if (!def) {
        return { ok: false, message: `Ação desconhecida: ${proposal.action}` };
      }

      // 1) Bloqueio absoluto para ações somente-humano
      if (def.permission === 'somente-humano') {
        appendPulseEvent(
          {
            category: 'governanca',
            title: `Política de compra acionada (${def.label})`,
            detail:
              'Solicitação redirecionada para decisão exclusiva de Geison ou Lucas na aba Estoque.',
            metaTag: 'Somente humano',
          },
          { actor: 'ia', confirmedBy: 'Bloqueado pela governança' }
        );
        return {
          ok: false,
          blocked: true,
          message:
            'Ação exclusiva de humano: o agente sugere, nunca compra. Apenas Geison ou Lucas podem aprovar ou recusar.',
        };
      }

      // 2) Exigir confirmação humana explícita para ações de nível "confirmar"
      if (def.permission === 'confirmar' && (!confirmedBy || !confirmedBy.trim())) {
        return {
          ok: false,
          blocked: true,
          message: 'Esta ação exige confirmação explícita de um operador (Lucas ou Geison).',
        };
      }

      // 3) Validação estrita do payload via Zod
      const validated = validateActionInput(proposal.action, proposal.input);
      if (!validated.ok) {
        return { ok: false, message: `Parâmetros inválidos: ${validated.error}` };
      }

      const origin: OperationOrigin = {
        actor: 'ia',
        confirmedBy: def.permission === 'auto' ? 'Automático (leitura)' : confirmedBy,
        actionName: proposal.action,
      };

      switch (proposal.action) {
        case 'navegar_aba': {
          const data = validated.data as { tab: TabKey };
          return navigateTab(data.tab, origin);
        }
        case 'trocar_periodo': {
          const data = validated.data as { periodo: ScenarioKey };
          return changeScenario(data.periodo, origin);
        }
        case 'filtrar_lista': {
          const data = validated.data as { alvo: FilterTarget; valor: string };
          return applyListFilter(data.alvo, data.valor, origin);
        }
        case 'abrir_drawer_integracao': {
          const data = validated.data as { drawer: 'yunes' | 'stone' | 'checklist' };
          setOpenDrawer(data.drawer, origin);
          return { ok: true, message: `Painel ${data.drawer.toUpperCase()} aberto.` };
        }
        case 'resumir_tela': {
          appendPulseEvent(
            {
              category: 'governanca',
              title: `Resumo operacional gerado pelo assistente`,
              detail: `Tela "${activeTab}" (${scenario.shortLabel}) analisada com contexto sem PII.`,
              metaTag: 'Auto · Resumo',
            },
            origin
          );
          return { ok: true, message: 'Resumo gerado com contexto sem dados pessoais.' };
        }
        case 'avancar_pedido': {
          const data = validated.data as {
            orderCode: string;
            stoneMethod?: StonePaymentMethod;
          };
          return advanceOrder(data.orderCode, data.stoneMethod, origin);
        }
        case 'resolver_repasse': {
          const data = validated.data as { handoffCode: string };
          return resolveHandoff(data.handoffCode, origin);
        }
        case 'converter_repasse_em_regra': {
          const data = validated.data as { handoffCode: string };
          return convertHandoffToRule(data.handoffCode, origin);
        }
        case 'ajustar_quantidade_compra': {
          const data = validated.data as { suggestionId: string; novaQuantidade: number };
          return adjustPurchaseQuantity(data.suggestionId, data.novaQuantidade, origin);
        }
        default:
          return { ok: false, message: 'Ação não suportada.' };
      }
    },
    [
      activeTab,
      adjustPurchaseQuantity,
      advanceOrder,
      appendPulseEvent,
      applyListFilter,
      changeScenario,
      convertHandoffToRule,
      navigateTab,
      resolveHandoff,
      scenario.shortLabel,
      setOpenDrawer,
    ]
  );

  const activeOrdersCount = useMemo(
    () => orders.filter((o) => o.status !== 'retirado-pago').length,
    [orders]
  );
  const stoneCollectedCount = useMemo(
    () => orders.filter((o) => o.status === 'retirado-pago').length,
    [orders]
  );
  const openHandoffsCount = useMemo(
    () => handoffs.filter((h) => h.status === 'aguardando').length,
    [handoffs]
  );
  const pendingPurchasesCount = useMemo(
    () => purchaseSuggestions.filter((p) => p.status === 'pendente').length,
    [purchaseSuggestions]
  );
  const latestOrderCode = orders[0]?.code ?? '#MT-4821';

  const value: OperationsContextValue = {
    activeTab,
    scenarioKey,
    scenario,
    openDrawer: openDrawerState,
    assistantOpen,
    orders,
    handoffs,
    purchaseSuggestions,
    pulseEvents,
    alerts: SMART_ALERTS,
    filters,
    activeOrdersCount,
    stoneCollectedCount,
    openHandoffsCount,
    pendingPurchasesCount,
    latestOrderCode,
    setOpenDrawer,
    setAssistantOpen,
    navigateTab,
    changeScenario,
    setAlertFilter,
    setOrdersFilter,
    setHandoffsFilter,
    setFefoFilter,
    applyListFilter,
    advanceOrder,
    simulateIncomingOrder,
    resetOrdersDemo,
    resolveHandoff,
    convertHandoffToRule,
    adjustPurchaseQuantity,
    decidePurchase,
    resetPurchaseDecision,
    buildSafeContext,
    executeAiAction,
  };

  return <OperationsContext.Provider value={value}>{children}</OperationsContext.Provider>;
}

export function useOperations(): OperationsContextValue {
  const ctx = useContext(OperationsContext);
  if (!ctx) {
    throw new Error('useOperations deve ser usado dentro de OperationsProvider');
  }
  return ctx;
}
