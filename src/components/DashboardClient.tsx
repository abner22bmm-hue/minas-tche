'use client';

import React, { useMemo, useState } from 'react';
import {
  Boxes,
  ClipboardList,
  Compass,
  CreditCard,
  Database,
  Headphones,
  LayoutDashboard,
  Megaphone,
  Menu,
  MessageSquareText,
  ShoppingBag,
  Store,
  X,
} from 'lucide-react';
import {
  INITIAL_HANDOFFS,
  INITIAL_PICKUP_ORDERS,
  INITIAL_PULSE_EVENTS,
  INITIAL_PURCHASE_SUGGESTIONS,
  SCENARIO_DATASETS,
  SMART_ALERTS,
} from '@/data/minasTcheData';
import {
  HumanHandoff,
  OperationPulseEvent,
  OrderStatus,
  PickupOrder,
  PurchaseSuggestion,
  ScenarioKey,
  StonePaymentMethod,
  TabKey,
} from '@/types/dashboard';
import { yunesMockAdapter } from '@/lib/adapters/yunes';
import { MinasTcheMark } from '@/components/BrandMark';
import { DrawerType, IntegrationDrawers } from '@/components/IntegrationDrawers';
import { OverviewTab } from '@/components/tabs/OverviewTab';
import { InboundTab } from '@/components/tabs/InboundTab';
import { OrdersTab } from '@/components/tabs/OrdersTab';
import { OutboundTab } from '@/components/tabs/OutboundTab';
import { HandoffsTab } from '@/components/tabs/HandoffsTab';
import { InventoryTab } from '@/components/tabs/InventoryTab';
import { EvolutionTab } from '@/components/tabs/EvolutionTab';

const TAB_HEADER_META: Record<TabKey, { title: string; subtitle: string }> = {
  'visao-geral': {
    title: 'Visão Geral — O Cérebro da Operação',
    subtitle: 'Impacto no atendimento WhatsApp, pedidos de retirada e alertas executivos para Geison e Lucas',
  },
  inbound: {
    title: 'Inbound — Atendimento Receptivo WhatsApp',
    subtitle: 'Fluxo de entrada, pico das sextas-feiras, funil de retirada e mix de pedidos simulado',
  },
  pedidos: {
    title: 'Pedidos — Fila pra Cozinha & Retirada',
    subtitle: 'Controle interativo de produção: 100% retirada no balcão + pagamento Stone presencial',
  },
  outbound: {
    title: 'Outbound — Reativação & Base Própria',
    subtitle: 'Mensagens cordiais para clientes da casa com respeito integral ao opt-out',
  },
  repasses: {
    title: 'Repasses pra Humano — Coexistência WhatsApp',
    subtitle: 'Transferências no mesmo número oficial com resumo estruturado e queda semana a semana',
  },
  estoque: {
    title: 'Estoque & Compras Assistidas',
    subtitle: 'Projeção por ficha técnica, radar FEFO e aprovação explícita de Geison ou Lucas',
  },
  evolucao: {
    title: 'Evolução do Agente — Minas Tchê × ROV',
    subtitle: 'Linha do tempo das fases, impacto na rotina dos sócios e simulador mensal',
  },
};

const SIMULATED_CUSTOMERS = [
  {
    name: 'Gustavo Henrique',
    phone: '(34) 9****-6219',
    flavor: '1/2 Pepperoni, 1/2 Portuguesa • borda catupiry [PREENCHER]',
    price: 88,
  },
  {
    name: 'Beatriz Martins',
    phone: '(34) 9****-3044',
    flavor: '1/2 Frango c/ Catupiry, 1/2 Quatro Queijos • sem orégano [PREENCHER]',
    price: 84,
  },
  {
    name: 'Lucas Prado',
    phone: '(34) 9****-9912',
    flavor: 'Combo Família Balcão + Refrigerante 2L [PREENCHER]',
    price: 98,
  },
];

function nowTimeString(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function DashboardClient() {
  const [activeTab, setActiveTab] = useState<TabKey>('visao-geral');
  const [scenarioKey, setScenarioKey] = useState<ScenarioKey>('sexta');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openDrawer, setOpenDrawer] = useState<DrawerType>(null);

  const [orders, setOrders] = useState<PickupOrder[]>(INITIAL_PICKUP_ORDERS);
  const [simCounter, setSimCounter] = useState(0);
  const [handoffs, setHandoffs] = useState<HumanHandoff[]>(INITIAL_HANDOFFS);
  const [purchaseSuggestions, setPurchaseSuggestions] = useState<PurchaseSuggestion[]>(
    INITIAL_PURCHASE_SUGGESTIONS
  );
  const [pulseEvents, setPulseEvents] = useState<OperationPulseEvent[]>(INITIAL_PULSE_EVENTS);

  const scenario = SCENARIO_DATASETS[scenarioKey];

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

  const appendPulseEvent = (event: Omit<OperationPulseEvent, 'id' | 'time'>) => {
    setPulseEvents((prev) => [
      {
        ...event,
        id: `pls-${Date.now()}`,
        time: nowTimeString(),
      },
      ...prev.slice(0, 14),
    ]);
  };

  const handleAdvanceOrder = async (orderId: string, stoneMethod?: StonePaymentMethod) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;

    const nextMap: Record<OrderStatus, OrderStatus> = {
      'na-fila': 'no-forno',
      'no-forno': 'pronto',
      pronto: 'retirado-pago',
      'retirado-pago': 'retirado-pago',
    };
    const nextStatus = nextMap[target.status];

    await yunesMockAdapter.syncOrderStatus(target.yunesSyncId, nextStatus);

    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== orderId) return o;
        return {
          ...o,
          status: nextStatus,
          stoneMethod: stoneMethod ?? o.stoneMethod,
          notes:
            nextStatus === 'no-forno'
              ? 'No forno a lenha agora • Aviso automático preparado'
              : nextStatus === 'pronto'
                ? 'Cliente avisado no WhatsApp para retirar no balcão'
                : `Retirado no balcão • Pago em ${stoneMethod ?? 'Maquininha Stone'}`,
        };
      })
    );

    appendPulseEvent({
      category: nextStatus === 'retirado-pago' ? 'stone' : 'yunes',
      title:
        nextStatus === 'no-forno'
          ? `Pedido ${target.code} entrou no forno`
          : nextStatus === 'pronto'
            ? `Pedido ${target.code} pronto p/ retirada`
            : `Pedido ${target.code} retirado & pago (${stoneMethod ?? 'Stone'})`,
      detail: `${target.customerName} • Atualizado via YunesAdapter`,
      metaTag: nextStatus === 'retirado-pago' ? 'Stone Balcão' : 'Status Cozinha',
    });
  };

  const handleSimulateIncomingOrder = async () => {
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
      metaTag: `Mock ${res.latencyMs}ms [PREENCHER]`,
    });
  };

  const handleResetOrdersDemo = () => {
    setOrders(INITIAL_PICKUP_ORDERS);
    setSimCounter(0);
  };

  const handleResolveHandoff = (handoffId: string) => {
    const target = handoffs.find((h) => h.id === handoffId);
    setHandoffs((prev) =>
      prev.map((h) =>
        h.id === handoffId
          ? { ...h, status: 'resolvido', assignedTo: 'Lucas (mesmo WhatsApp)' }
          : h
      )
    );
    if (target) {
      appendPulseEvent({
        category: 'repasse',
        title: `Repasse ${target.code} resolvido no balcão`,
        detail: `${target.customerName} (${target.reason}) • Atendido no mesmo número`,
        metaTag: 'Coexistência Meta',
      });
    }
  };

  const handleConvertHandoffToRule = (handoffId: string) => {
    const target = handoffs.find((h) => h.id === handoffId);
    setHandoffs((prev) =>
      prev.map((h) => (h.id === handoffId ? { ...h, convertedToRule: true } : h))
    );
    if (target) {
      appendPulseEvent({
        category: 'governanca',
        title: `Novo aprendizado adicionado à IA (${target.code})`,
        detail: target.learnedRuleProposal ?? 'Regra incorporada para reduzir repasses.',
        metaTag: 'Evolução IA',
      });
    }
  };

  const handleAdjustQuantity = (id: string, nextQty: number) => {
    setPurchaseSuggestions((prev) =>
      prev.map((p) => (p.id === id ? { ...p, adjustedQty: nextQty } : p))
    );
  };

  const handleDecidePurchase = (
    id: string,
    status: 'aprovado-geison' | 'aprovado-lucas' | 'recusado'
  ) => {
    const target = purchaseSuggestions.find((p) => p.id === id);
    const decidedAt = nowTimeString().slice(0, 5);
    setPurchaseSuggestions((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status, decidedAt } : p))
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
        metaTag: 'Fase 2 Aprovação',
      });
    }
  };

  const handleResetPurchaseDecision = (id: string) => {
    setPurchaseSuggestions((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, status: 'pendente', decidedAt: undefined } : p
      )
    );
  };

  const navItems: Array<{
    key: TabKey;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    phaseChip?: string;
  }> = [
    {
      key: 'visao-geral',
      label: 'Visão Geral',
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      key: 'inbound',
      label: 'Inbound',
      icon: <MessageSquareText className="h-4 w-4" />,
    },
    {
      key: 'pedidos',
      label: 'Pedidos',
      icon: <ShoppingBag className="h-4 w-4" />,
      badge: activeOrdersCount,
    },
    {
      key: 'outbound',
      label: 'Outbound',
      icon: <Megaphone className="h-4 w-4" />,
    },
    {
      key: 'repasses',
      label: 'Repasses p/ Humano',
      icon: <Headphones className="h-4 w-4" />,
      badge: openHandoffsCount > 0 ? openHandoffsCount : undefined,
    },
    {
      key: 'estoque',
      label: 'Estoque & Compras',
      icon: <Boxes className="h-4 w-4" />,
      phaseChip: 'FASE 2',
      badge: pendingPurchasesCount > 0 ? pendingPurchasesCount : undefined,
    },
    {
      key: 'evolucao',
      label: 'Evolução do Agente',
      icon: <Compass className="h-4 w-4" />,
    },
  ];

  const handleSelectTab = (tab: TabKey) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const tabHeader = TAB_HEADER_META[activeTab];
  const latestOrderCode = orders[0]?.code ?? '#MT-4821';

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#171311] text-[#FAF6F0]">
      <div>
        {/* Brand Block */}
        <div className="px-5 py-5 border-b border-[#2F2621]">
          <div className="flex items-center gap-3">
            <MinasTcheMark className="h-10 w-10 shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-lg font-bold tracking-tight text-white leading-none">
                Minas Tchê
              </div>
              <div className="text-[11px] text-[#B8ABA0] mt-1 truncate">
                Central Operacional IA • Uberlândia
              </div>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-[#2F2621] flex items-center justify-between text-[10px] uppercase tracking-widest text-[#8F8278]">
            <span>Projeto por</span>
            <span className="font-semibold text-[#D97706]">ROV Soluções Inteligentes</span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="px-3 py-4 space-y-1" aria-label="Navegação Principal">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectTab(item.key)}
                className={`w-full flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-all ${
                  active
                    ? 'bg-[#2A211D] text-white border-l-2 border-l-[#C81E1E]'
                    : 'text-[#C7BBAE] hover:bg-[#211B18] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className={active ? 'text-[#C81E1E]' : 'text-[#8F8278]'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>

                <span className="flex items-center gap-1.5 shrink-0">
                  {item.phaseChip && (
                    <span className="rounded bg-[#D97706]/20 border border-[#D97706]/40 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-[#F59E0B]">
                      {item.phaseChip}
                    </span>
                  )}
                  {item.badge !== undefined && (
                    <span
                      className={`font-mono-num rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-[#C81E1E] text-white'
                          : 'bg-[#211B18] text-[#FAF6F0] border border-[#3B302A]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Sidebar Footer: Operational Rules + Checklist Button */}
      <div className="p-4 space-y-3 border-t border-[#2F2621]">
        <div className="rounded-xl bg-[#211B18] border border-[#2F2621] p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#F59E0B]">
            <Store className="h-3.5 w-3.5" />
            <span>Regras Invioláveis da Casa</span>
          </div>
          <p className="text-[11px] text-[#C7BBAE] leading-relaxed">
            Sem delivery • <strong className="text-white">100% Retirada no Balcão</strong> •
            Pagamento exclusivo na <strong className="text-white">Stone</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setOpenDrawer('checklist');
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-between rounded-xl bg-[#2A211D] hover:bg-[#382C26] border border-[#473830] px-3.5 py-2.5 text-xs font-semibold text-[#FAF6F0] transition-colors"
        >
          <span className="flex items-center gap-2">
            <ClipboardList className="h-3.5 w-3.5 text-[#D97706]" />
            <span>Pendências [PREENCHER]</span>
          </span>
          <span className="font-mono-num text-[10px] rounded bg-[#171311] px-1.5 py-0.5 text-[#D97706]">
            Checklist
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF6F0] text-[#1A1512]">
      {/* Desktop Permanent Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 border-r border-[#2F2621] sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-[#171311]/60 backdrop-blur-[2px]"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 h-full relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 z-10 rounded-lg p-1.5 text-[#C7BBAE] hover:bg-[#2A211D]"
              aria-label="Fechar menu"
            >
              <X className="h-5 w-5" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 border-b border-[#E6DDD0] bg-[#FAF6F0]/95 backdrop-blur-sm">
          <div className="px-4 sm:px-6 lg:px-8 py-4 space-y-3">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              {/* Title & Demo Stamp */}
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="lg:hidden mt-0.5 rounded-lg border border-[#E6DDD0] bg-white p-2 text-[#1A1512]"
                  aria-label="Abrir navegação"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="font-display text-xl sm:text-2xl font-bold text-[#1A1512]">
                      {tabHeader.title}
                    </h1>
                    <button
                      type="button"
                      onClick={() => setOpenDrawer('checklist')}
                      className="rounded-md bg-[#F3ECE1] border border-[#D5C8B6] px-2 py-0.5 text-[11px] font-medium text-[#5C524B] hover:bg-[#EAE0D0] transition-colors"
                      title="Clique para abrir o checklist do que precisa ser preenchido ou confirmado"
                    >
                      Demo Interativa • Dados simulados [PREENCHER]
                    </button>
                  </div>
                  <p className="text-xs text-[#5C524B] mt-0.5">{tabHeader.subtitle}</p>
                </div>
              </div>

              {/* Right Controls: Scenario Selector + Yunes & Stone Clickable Statuses */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Scenario Selector */}
                <div
                  className="inline-flex rounded-xl bg-[#F3ECE1] p-1 border border-[#E6DDD0]"
                  role="group"
                  aria-label="Selecionar cenário de período"
                >
                  {(
                    [
                      { key: 'sexta', label: 'Sexta-feira (Pico ~300)' },
                      { key: 'semana', label: 'Semana Atual' },
                      { key: 'mes', label: 'Últimos 30 Dias' },
                    ] as const
                  ).map((item) => {
                    const active = scenarioKey === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setScenarioKey(item.key)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${
                          active
                            ? 'bg-[#1A1512] text-white shadow-sm'
                            : 'text-[#5C524B] hover:text-[#1A1512]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {/* Clickable Yunes Status */}
                <button
                  type="button"
                  onClick={() => setOpenDrawer('yunes')}
                  className="inline-flex items-center gap-2 rounded-xl bg-white border border-[#E6DDD0] px-3 py-2 text-xs font-semibold text-[#1A1512] hover:border-[#D97706] hover:bg-[#FFFBEB] transition-colors"
                >
                  <Database className="h-3.5 w-3.5 text-[#D97706]" />
                  <span>Yunes: Mock Ativo</span>
                  <span className="font-mono-num text-[10px] rounded bg-[#F3ECE1] px-1.5 py-0.5 text-[#6B5B4D]">
                    [PREENCHER]
                  </span>
                </button>

                {/* Clickable Stone Status */}
                <button
                  type="button"
                  onClick={() => setOpenDrawer('stone')}
                  className="inline-flex items-center gap-2 rounded-xl bg-white border border-[#E6DDD0] px-3 py-2 text-xs font-semibold text-[#1A1512] hover:border-[#15803D] hover:bg-[#F0FDF4] transition-colors"
                >
                  <CreditCard className="h-3.5 w-3.5 text-[#15803D]" />
                  <span>Stone: Só Retirada</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Active Tab Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'visao-geral' && (
            <OverviewTab
              scenario={scenario}
              alerts={SMART_ALERTS}
              pulseEvents={pulseEvents}
              pendingPurchasesCount={pendingPurchasesCount}
              openHandoffsCount={openHandoffsCount}
              onNavigate={handleSelectTab}
            />
          )}

          {activeTab === 'inbound' && <InboundTab scenario={scenario} />}

          {activeTab === 'pedidos' && (
            <OrdersTab
              orders={orders}
              onAdvanceOrder={handleAdvanceOrder}
              onSimulateIncomingOrder={handleSimulateIncomingOrder}
              onResetOrdersDemo={handleResetOrdersDemo}
            />
          )}

          {activeTab === 'outbound' && <OutboundTab scenario={scenario} />}

          {activeTab === 'repasses' && (
            <HandoffsTab
              scenario={scenario}
              handoffs={handoffs}
              onResolveHandoff={handleResolveHandoff}
              onConvertHandoffToRule={handleConvertHandoffToRule}
            />
          )}

          {activeTab === 'estoque' && (
            <InventoryTab
              suggestions={purchaseSuggestions}
              onAdjustQuantity={handleAdjustQuantity}
              onDecidePurchase={handleDecidePurchase}
              onResetPurchaseDecision={handleResetPurchaseDecision}
            />
          )}

          {activeTab === 'evolucao' && <EvolutionTab />}
        </main>

        {/* Subtle Footer */}
        <footer className="border-t border-[#E6DDD0] bg-[#F3ECE1]/60 px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-[#5C524B]">
            <span>
              <strong>Minas Tchê</strong> (Uberlândia, MG) • Painel Demonstrativo de Operação &amp; IA
            </span>
            <span>
              Desenvolvido por <strong className="text-[#1A1512]">ROV Soluções Inteligentes</strong> •
              Itens marcados com <code className="font-mono-num">[PREENCHER]</code> e{' '}
              <code className="font-mono-num">[CONFIRMAR]</code> aguardam dados reais
            </span>
          </div>
        </footer>
      </div>

      {/* Integration & Checklist Drawers */}
      <IntegrationDrawers
        openDrawer={openDrawer}
        onClose={() => setOpenDrawer(null)}
        lastOrderCode={latestOrderCode}
        stoneCollectedCount={stoneCollectedCount}
      />
    </div>
  );
}
