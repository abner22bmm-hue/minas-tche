'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
import { ThemeToggle } from '@/components/ThemeToggle';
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
    title: 'Visão geral',
    subtitle: 'O que a IA mudou no atendimento, nos pedidos e no caixa',
  },
  inbound: {
    title: 'Atendimento no WhatsApp',
    subtitle: 'Fluxo de entrada, pico das sextas-feiras, funil de retirada e mix de pedidos simulado',
  },
  pedidos: {
    title: 'Fila da cozinha',
    subtitle: 'Controle interativo de produção: 100% retirada no balcão + pagamento Stone presencial',
  },
  outbound: {
    title: 'Reativação de clientes',
    subtitle: 'Mensagens cordiais para clientes da casa com respeito integral ao opt-out',
  },
  repasses: {
    title: 'Repasses para humano',
    subtitle: 'Transferências no mesmo número oficial com resumo estruturado e queda semana a semana',
  },
  estoque: {
    title: 'Estoque e compras',
    subtitle: 'Projeção por ficha técnica, radar FEFO e aprovação explícita de Geison ou Lucas',
  },
  evolucao: {
    title: 'Evolução do agente',
    subtitle: 'Linha do tempo das fases, impacto na rotina dos sócios e simulador mensal',
  },
};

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

  // Revela as seções abaixo da dobra conforme o scroll (uma vez por aba).
  useEffect(() => {
    const sections = Array.from(document.querySelectorAll<HTMLElement>('#conteudo > div > section'));
    const fold = window.innerHeight * 0.9;
    const pending = sections.filter((el) => el.getBoundingClientRect().top > fold);
    if (pending.length === 0 || !('IntersectionObserver' in window)) return;
    pending.forEach((el) => el.classList.add('reveal'));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
    );
    pending.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [activeTab]);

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
      metaTag: `Mock ${res.latencyMs}ms`,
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
      label: 'Visão geral',
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      key: 'inbound',
      label: 'Atendimento',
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
      label: 'Reativação',
      icon: <Megaphone className="h-4 w-4" />,
    },
    {
      key: 'repasses',
      label: 'Repasses',
      icon: <Headphones className="h-4 w-4" />,
      badge: openHandoffsCount > 0 ? openHandoffsCount : undefined,
    },
    {
      key: 'estoque',
      label: 'Estoque',
      icon: <Boxes className="h-4 w-4" />,
      phaseChip: 'FASE 2',
      badge: pendingPurchasesCount > 0 ? pendingPurchasesCount : undefined,
    },
    {
      key: 'evolucao',
      label: 'Evolução',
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
    <div className="rail-texture flex h-full flex-col justify-between text-rail-text border-r border-rail-border">
      <div>
        {/* Brand Block */}
        <div className="px-5 py-5 border-b border-rail-border">
          <div className="flex items-center gap-3">
            <MinasTcheMark className="h-10 w-10 shrink-0" />
            <div className="min-w-0">
              <div className="font-display text-lg font-bold tracking-tight text-text-on-solid leading-none">
                Minas Tchê
              </div>
              <div className="text-[11px] text-rail-text-secondary mt-1 truncate">
                Central IA · Uberlândia
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-rail-text-muted">Projeto ROV Soluções Inteligentes</p>
        </div>

        {/* Navigation Links */}
        <nav className="px-3 py-4 space-y-1" aria-label="Navegação principal">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectTab(item.key)}
                aria-current={active ? 'page' : undefined}
                className={`relative w-full flex items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-left text-[13px] font-medium transition-colors duration-150 ${
                  active
                    ? 'bg-white/[0.08] text-text-on-solid before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-rail-accent'
                    : 'text-rail-text-secondary hover:bg-white/[0.05] hover:text-text-on-solid'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className={active ? 'text-rail-accent' : 'text-rail-text-muted'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>

                <span className="flex items-center gap-1.5 shrink-0">
                  {item.phaseChip && (
                    <span className="rounded bg-rail-raised border border-rail-warning/40 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-rail-warning">
                      {item.phaseChip}
                    </span>
                  )}
                  {item.badge !== undefined && (
                    <span
                      className={`font-mono-num rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-accent-solid text-text-on-solid'
                          : 'bg-rail-surface text-rail-text border border-rail-border-strong'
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
      <div className="p-4 space-y-3 border-t border-rail-border">
        <div className="rounded-xl bg-rail-surface border border-rail-border p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rail-warning">
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Regras da casa</span>
          </div>
          <p className="text-[11px] text-rail-text-secondary leading-relaxed">
            Sem delivery. <strong className="text-text-on-solid">Só retirada no balcão</strong>, com
            pagamento na <strong className="text-text-on-solid">Stone</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setOpenDrawer('checklist');
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-between rounded-xl bg-rail-raised hover:bg-rail-raised-hover border border-rail-border-strong px-3.5 py-2.5 text-xs font-semibold text-rail-text transition-colors"
        >
          <span className="flex items-center gap-2">
            <ClipboardList className="h-3.5 w-3.5 text-rail-warning" aria-hidden="true" />
            <span>O que falta preencher</span>
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="page-texture min-h-screen flex text-text-primary">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-lg focus:bg-bg-surface focus:text-text-primary focus:border focus:border-border-strong focus:px-4 focus:py-2 focus:text-sm focus:font-semibold"
      >
        Pular para o conteúdo
      </a>
      {/* Desktop Permanent Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-bg-rail/60 backdrop-blur-[2px]"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 h-full relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 z-10 rounded-lg p-1.5 text-rail-text-secondary hover:bg-rail-raised hover:text-text-on-solid"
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
        <header className="sticky top-0 z-30 border-b border-border-subtle bg-bg-page/90 backdrop-blur-md">
          <div className="px-4 sm:px-6 lg:px-8 py-3 lg:py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden rounded-lg border border-border-default bg-bg-surface p-2 text-text-primary"
                aria-label="Abrir navegação"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h1 className="font-display text-xl sm:text-2xl font-bold text-text-primary truncate">
                    {tabHeader.title}
                  </h1>
                  <button
                    type="button"
                    onClick={() => setOpenDrawer('checklist')}
                    className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-bg-subtle border border-border-subtle px-2.5 py-1 text-[11px] font-medium text-text-secondary hover:bg-bg-surface hover:text-text-primary transition-colors"
                    title="Abrir checklist do que ainda precisa de dado real"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-border-strong" aria-hidden="true" />
                    Dados de demonstração
                  </button>
                </div>
                <p className="hidden sm:block text-[13px] text-text-secondary mt-0.5">{tabHeader.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              <div
                className="inline-flex shrink-0 rounded-lg bg-bg-subtle border border-border-subtle p-1"
                role="group"
                aria-label="Selecionar período"
              >
                {(
                  [
                    { key: 'sexta', label: 'Sexta (pico)' },
                    { key: 'semana', label: 'Semana' },
                    { key: 'mes', label: '30 dias' },
                  ] as const
                ).map((item) => {
                  const active = scenarioKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setScenarioKey(item.key)}
                      className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                        active
                          ? 'bg-bg-surface text-text-primary shadow-sm border border-border-subtle'
                          : 'text-text-secondary hover:text-text-primary border border-transparent'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <ThemeToggle />

              <button
                type="button"
                onClick={() => setOpenDrawer('yunes')}
                className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-bg-surface border border-border-default px-3 py-2 text-xs font-semibold text-text-primary hover:border-warning-graphic transition-colors"
              >
                <span className="live-dot h-2 w-2 rounded-full bg-warning-graphic" aria-hidden="true" />
                <Database className="h-3.5 w-3.5 text-warning-text" aria-hidden="true" />
                Yunes
              </button>

              <button
                type="button"
                onClick={() => setOpenDrawer('stone')}
                className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-bg-surface border border-border-default px-3 py-2 text-xs font-semibold text-text-primary hover:border-success-solid transition-colors"
              >
                <CreditCard className="h-3.5 w-3.5 text-success-text" aria-hidden="true" />
                Stone
              </button>
            </div>
          </div>
        </header>

        {/* Active Tab Viewport */}
        <main id="conteudo" key={activeTab} className="tab-enter flex-1 px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1360px] w-full mx-auto">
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
        <footer className="border-t border-border-subtle bg-bg-subtle/60 px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-text-secondary">
            <span>
              <strong className="text-text-primary">Minas Tchê</strong> (Uberlândia, MG) • Painel demonstrativo de operação e IA
            </span>
            <span>Itens marcados como <em>simulado</em> ou <em>a confirmar</em> aguardam dados reais.</span>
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
