'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  Plus,
  RotateCcw,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { OrderStatus, PickupOrder, StonePaymentMethod } from '@/types/dashboard';
import { formatBRL } from '@/lib/formatters';
import { BannerMedia } from '@/components/ui/BannerMedia';
import { FillTag } from '@/components/ui/FillTag';
import { EmptyState } from '@/components/ui/StateFeedback';

interface OrdersTabProps {
  orders: PickupOrder[];
  onAdvanceOrder: (orderId: string, stoneMethod?: StonePaymentMethod) => void;
  onSimulateIncomingOrder: () => void;
  onResetOrdersDemo: () => void;
  filter?: 'todos' | OrderStatus;
  onFilterChange?: (filter: 'todos' | OrderStatus) => void;
}

const STATUS_META: Record<
  OrderStatus,
  { label: string; badgeClass: string; nextAction?: string }
> = {
  'na-fila': {
    label: 'Na fila (Yunes)',
    badgeClass: 'bg-warning-subtle text-warning-text border-warning-graphic/35',
    nextAction: 'Enviar para o forno',
  },
  'no-forno': {
    label: 'No forno',
    badgeClass: 'bg-accent-subtle text-accent-text border-accent-solid/30',
    nextAction: 'Marcar pronto para retirada',
  },
  pronto: {
    label: 'Pronto para retirada',
    badgeClass: 'bg-success-subtle text-success-text border-success-solid/30',
    nextAction: 'Confirmar retirada e Stone',
  },
  'retirado-pago': {
    label: 'Retirado e pago (Stone)',
    badgeClass: 'bg-bg-subtle text-text-primary border-border-default',
  },
};

const STONE_METHODS: StonePaymentMethod[] = [
  'Crédito (Stone)',
  'Débito (Stone)',
  'Pix Maquininha (Stone)',
];

export function OrdersTab({
  orders,
  onAdvanceOrder,
  onSimulateIncomingOrder,
  onResetOrdersDemo,
  filter: controlledFilter,
  onFilterChange,
}: OrdersTabProps) {
  const [internalFilter, setInternalFilter] = useState<'todos' | OrderStatus>('todos');
  const filter = controlledFilter ?? internalFilter;
  const setFilter = onFilterChange ?? setInternalFilter;

  const [stonePickerOrderId, setStonePickerOrderId] = useState<string | null>(null);

  const counts = useMemo(() => {
    return {
      todos: orders.length,
      'na-fila': orders.filter((o) => o.status === 'na-fila').length,
      'no-forno': orders.filter((o) => o.status === 'no-forno').length,
      pronto: orders.filter((o) => o.status === 'pronto').length,
      'retirado-pago': orders.filter((o) => o.status === 'retirado-pago').length,
    };
  }, [orders]);

  const stoneTotal = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'retirado-pago')
        .reduce((acc, o) => acc + o.totalAmount, 0),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    if (filter === 'todos') return orders;
    return orders.filter((o) => o.status === filter);
  }, [orders, filter]);

  return (
    <div className="space-y-6">
      {/* 1 Destaque principal: regra operacional inviolável com foto do balcão */}
      <section className="media-banner rounded-2xl bg-bg-rail text-rail-text px-6 py-6 lg:px-8 lg:py-8 lg:min-h-[200px] border border-rail-border flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <BannerMedia image="/assets/counter-pickup-editorial.webp" position="70% 60%" />
        <div className="flex items-start gap-3.5 max-w-2xl">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rail-raised border border-rail-border-strong">
            <Store className="h-5 w-5 text-rail-warning" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-text-on-solid">
              100% retirada no balcão, pagamento na Stone
            </h2>
            <p className="text-xs text-rail-text-secondary mt-1 leading-relaxed">
              Não fazemos delivery e não enviamos link de pagamento online. Avance o status abaixo
              para simular em tempo real o fluxo da cozinha até a retirada e cobrança presencial no
              balcão.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onSimulateIncomingOrder}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent-solid px-3.5 py-2 text-xs font-semibold text-text-on-solid hover:bg-accent-solid-hover transition-colors"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Simular novo pedido WhatsApp
          </button>
          <button
            type="button"
            onClick={onResetOrdersDemo}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rail-raised border border-rail-border-strong px-3 py-2 text-xs font-medium text-rail-text hover:bg-rail-raised-hover transition-colors"
            title="Restaurar fila inicial da demonstração"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Resetar demo
          </button>
        </div>
      </section>

      {/* 4 KPIs da fila da cozinha e retirada (DESIGN.md §3) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Na fila (Yunes)</span>
            <Clock className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {counts['na-fila']}
          </div>
          <p className="mt-2 text-xs text-text-secondary">Aguardando entrada no forno a lenha</p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>No forno</span>
            <Flame className="h-4 w-4 text-accent-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-accent-text font-mono-num">
            {counts['no-forno']}
          </div>
          <p className="mt-2 text-xs text-text-secondary">Em assamento para janela agendada</p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Prontos para retirada</span>
            <ShoppingBag className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-success-text font-mono-num">
            {counts.pronto}
          </div>
          <p className="mt-2 text-xs text-text-secondary">Cliente avisado no WhatsApp</p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Retirados e pagos (Stone)</span>
            <CreditCard className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-text-primary font-mono-num">
              {counts['retirado-pago']}
            </span>
            <span className="font-mono-num text-xs font-semibold text-success-text">
              {formatBRL(stoneTotal)}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
            <span>Recebido no balcão</span>
            <FillTag variant="preencher" compact />
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar pedidos por etapa">
          {(
            [
              { key: 'todos', label: 'Todos na fila' },
              { key: 'na-fila', label: 'Na fila (Yunes)' },
              { key: 'no-forno', label: 'No forno' },
              { key: 'pronto', label: 'Prontos para retirada' },
              { key: 'retirado-pago', label: 'Retirados e pagos (Stone)' },
            ] as const
          ).map((item) => {
            const active = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.key)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-text-primary text-bg-page border-text-primary'
                    : 'bg-bg-surface text-text-secondary border-border-default hover:bg-bg-subtle hover:text-text-primary'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`font-mono-num rounded-md px-1.5 py-0.5 text-[11px] ${
                    active ? 'bg-bg-page/15 text-bg-page' : 'bg-bg-subtle text-text-primary'
                  }`}
                >
                  {counts[item.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <span>Preços e sabores simulados</span>
          <FillTag variant="preencher" compact />
        </div>
      </section>

      {/* Orders Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredOrders.length === 0 ? (
          <div className="lg:col-span-2">
            <EmptyState
              icon={<ShoppingBag className="h-5 w-5" aria-hidden="true" />}
              title="Nenhum pedido neste estágio no momento"
              description="Use “Simular novo pedido WhatsApp” ou limpe o filtro para visualizar todos os pedidos da fila."
              actionLabel={filter !== 'todos' ? 'Ver todos os pedidos' : 'Simular novo pedido'}
              onAction={
                filter !== 'todos' ? () => setFilter('todos') : onSimulateIncomingOrder
              }
            />
          </div>
        ) : (
          filteredOrders.map((order) => {
            const meta = STATUS_META[order.status];
            const isPickingStone = stonePickerOrderId === order.id;

            return (
              <article
                key={order.id}
                className="editorial-card rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Top Row: Code + Status + Pickup Time */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono-num text-base font-bold text-text-primary">
                        {order.code}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                      >
                        {order.status === 'no-forno' && <Flame className="h-3 w-3" aria-hidden="true" />}
                        {order.status === 'retirado-pago' && (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        )}
                        {meta.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-text-primary">
                        <Clock className="h-3.5 w-3.5 text-warning-graphic" aria-hidden="true" />
                        Retira {order.pickupTime}
                      </span>
                      <span className="font-mono-num text-text-muted">
                        {order.elapsedMinutes} min
                      </span>
                    </div>
                  </div>

                  {/* Customer + Channel */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-text-primary">{order.customerName}</span>
                      <span className="text-text-muted ml-2 font-mono-num">
                        {order.customerPhoneMasked}
                      </span>
                    </div>
                    <span className="rounded bg-bg-subtle border border-border-subtle px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                      {order.sourceChannel}
                    </span>
                  </div>

                  {/* Items List */}
                  <div className="rounded-xl bg-bg-page border border-border-subtle p-3.5 space-y-2">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-3">
                        <div className="text-xs">
                          <div className="font-semibold text-text-primary">
                            {item.quantity}x {item.name}
                          </div>
                          <div className="text-text-secondary mt-0.5 leading-relaxed">
                            {item.details}
                          </div>
                        </div>
                        <span className="font-mono-num text-xs font-semibold text-text-primary shrink-0">
                          {formatBRL(item.unitPrice * item.quantity, 2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {order.notes && (
                    <p className="text-xs text-text-secondary italic">{order.notes}</p>
                  )}
                </div>

                {/* Footer: Yunes Sync + Stone + Advance Action */}
                <div className="pt-3 border-t border-border-subtle space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-[11px] text-text-muted">
                        Yunes: {order.yunesSyncId} ({order.yunesLatencyMs}ms)
                      </span>
                      {order.stoneMethod ? (
                        <span className="inline-flex items-center gap-1 rounded bg-success-subtle border border-success-solid/30 px-2 py-0.5 text-[11px] font-semibold text-success-text">
                          <CreditCard className="h-3 w-3" aria-hidden="true" />
                          {order.stoneMethod}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-text-secondary">
                          <CreditCard className="h-3 w-3 text-text-muted" aria-hidden="true" />
                          Pagar na Stone na retirada
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-text-secondary">Total</span>
                      <span className="font-mono-num text-base font-bold text-text-primary">
                        {formatBRL(order.totalAmount, 2)}
                      </span>
                      <FillTag variant="preencher" compact />
                    </div>
                  </div>

                  {/* Interactive Stage Progression */}
                  {order.status !== 'retirado-pago' && (
                    <div>
                      {order.status === 'pronto' && isPickingStone ? (
                        <div className="rounded-xl bg-success-subtle border border-success-solid/30 p-3 space-y-2">
                          <div className="text-[11px] font-semibold text-success-text">
                            Registrar forma paga na maquininha Stone (balcão):
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {STONE_METHODS.map((method) => (
                              <button
                                key={method}
                                type="button"
                                onClick={() => {
                                  onAdvanceOrder(order.id, method);
                                  setStonePickerOrderId(null);
                                }}
                                className="rounded-lg bg-success-solid px-2.5 py-1.5 text-xs font-semibold text-text-on-solid hover:opacity-90 transition-opacity"
                              >
                                {method}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setStonePickerOrderId(null)}
                              className="rounded-lg bg-bg-surface border border-border-default px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (order.status === 'pronto') {
                              setStonePickerOrderId(order.id);
                            } else {
                              onAdvanceOrder(order.id);
                            }
                          }}
                          className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors ${
                            order.status === 'pronto'
                              ? 'bg-success-solid text-text-on-solid hover:opacity-90'
                              : order.status === 'no-forno'
                                ? 'bg-accent-solid text-text-on-solid hover:bg-accent-solid-hover'
                                : 'bg-text-primary text-bg-page hover:opacity-90'
                          }`}
                        >
                          <span>{meta.nextAction}</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
