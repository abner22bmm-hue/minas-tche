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

interface OrdersTabProps {
  orders: PickupOrder[];
  onAdvanceOrder: (orderId: string, stoneMethod?: StonePaymentMethod) => void;
  onSimulateIncomingOrder: () => void;
  onResetOrdersDemo: () => void;
}

const STATUS_META: Record<
  OrderStatus,
  { label: string; badgeClass: string; nextAction?: string }
> = {
  'na-fila': {
    label: 'Na Fila (Yunes)',
    badgeClass: 'bg-[#FFFBEB] text-[#8A4506] border-[#F59E0B]/40',
    nextAction: 'Enviar p/ Forno',
  },
  'no-forno': {
    label: 'No Forno',
    badgeClass: 'bg-[#FEF2F2] text-[#B82914] border-[#B82914]/30',
    nextAction: 'Marcar Pronto p/ Retirada',
  },
  pronto: {
    label: 'Pronto p/ Retirada',
    badgeClass: 'bg-[#F0FDF4] text-[#15803D] border-[#15803D]/30',
    nextAction: 'Confirmar Retirada & Stone',
  },
  'retirado-pago': {
    label: 'Retirado & Pago (Stone)',
    badgeClass: 'bg-[#EFECE6] text-[#181512] border-[#D0C8BC]',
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
}: OrdersTabProps) {
  const [filter, setFilter] = useState<'todos' | OrderStatus>('todos');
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

  const filteredOrders = useMemo(() => {
    if (filter === 'todos') return orders;
    return orders.filter((o) => o.status === filter);
  }, [orders, filter]);

  return (
    <div className="space-y-6">
      {/* Operational Inviolable Rule Banner */}
      <section className="media-banner rounded-2xl bg-[#161311] text-[#F7F5F0] px-6 py-6 lg:px-8 lg:py-8 lg:min-h-[200px] border border-[#2F2621] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <BannerMedia image="/assets/counter-pickup-editorial.webp" position="70% 60%" />
        <div className="flex items-start gap-3.5">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2A211D] border border-[#473830]">
            <Store className="h-5 w-5 text-[#C26A0A]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                100% retirada no balcão, pagamento na Stone
              </h2>
            </div>
            <p className="text-xs text-[#C7BBAE] mt-1 leading-relaxed">
              Não fazemos delivery e não enviamos link de pagamento online. Avance o status abaixo
              para simular em tempo real o fluxo da cozinha até a retirada e cobrança presencial no balcão.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onSimulateIncomingOrder}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#B82914] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#99200E] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Simular Novo Pedido WhatsApp
          </button>
          <button
            type="button"
            onClick={onResetOrdersDemo}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2A211D] border border-[#473830] px-3 py-2 text-xs font-medium text-[#E6E0D6] hover:bg-[#382C26] transition-colors"
            title="Restaurar fila inicial da demonstração"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Resetar Demo
          </button>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'todos', label: 'Todos na Fila' },
              { key: 'na-fila', label: 'Na Fila (Yunes)' },
              { key: 'no-forno', label: 'No Forno' },
              { key: 'pronto', label: 'Pronto p/ Retirada' },
              { key: 'retirado-pago', label: 'Retirado & Pago (Stone)' },
            ] as const
          ).map((item) => {
            const active = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-[#181512] text-white border-[#181512]'
                    : 'bg-white text-[#575049] border-[#E6E0D6] hover:bg-[#EFECE6]'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`font-mono-num rounded-md px-1.5 py-0.5 text-[11px] ${
                    active ? 'bg-white/15 text-white' : 'bg-[#F7F5F0] text-[#181512]'
                  }`}
                >
                  {counts[item.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs text-[#575049]">
          <span>Preços &amp; sabores simulados</span>
          <FillTag variant="preencher" compact />
        </div>
      </section>

      {/* Orders Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredOrders.length === 0 ? (
          <div className="lg:col-span-2 editorial-card rounded-2xl p-10 text-center">
            <ShoppingBag className="h-8 w-8 text-[#686058] mx-auto" />
            <p className="mt-3 text-sm font-semibold text-[#181512]">
              Nenhum pedido neste estágio no momento.
            </p>
            <p className="mt-1 text-xs text-[#575049]">
              Use &ldquo;Simular Novo Pedido WhatsApp&rdquo; ou mude o filtro acima para visualizar outros pedidos.
            </p>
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
                      <span className="font-mono-num text-base font-bold text-[#181512]">
                        {order.code}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                      >
                        {order.status === 'no-forno' && <Flame className="h-3 w-3" />}
                        {order.status === 'retirado-pago' && <CheckCircle2 className="h-3 w-3" />}
                        {meta.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-[#181512]">
                        <Clock className="h-3.5 w-3.5 text-[#C26A0A]" />
                        Retira {order.pickupTime}
                      </span>
                      <span className="font-mono-num text-[#686058]">
                        {order.elapsedMinutes} min
                      </span>
                    </div>
                  </div>

                  {/* Customer + Channel */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-[#181512]">{order.customerName}</span>
                      <span className="text-[#686058] ml-2 font-mono-num">
                        {order.customerPhoneMasked}
                      </span>
                    </div>
                    <span className="rounded bg-[#F7F5F0] border border-[#E6E0D6] px-2 py-0.5 text-[11px] font-medium text-[#575049]">
                      {order.sourceChannel}
                    </span>
                  </div>

                  {/* Items List */}
                  <div className="rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] p-3.5 space-y-2">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-3">
                        <div className="text-xs">
                          <div className="font-semibold text-[#181512]">
                            {item.quantity}x {item.name}
                          </div>
                          <div className="text-[#575049] mt-0.5 leading-relaxed">
                            {item.details}
                          </div>
                        </div>
                        <span className="font-mono-num text-xs font-semibold text-[#181512] shrink-0">
                          {formatBRL(item.unitPrice * item.quantity, 2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {order.notes && (
                    <p className="text-xs text-[#575049] italic">{order.notes}</p>
                  )}
                </div>

                {/* Footer: Yunes Sync + Stone + Advance Action */}
                <div className="pt-3 border-t border-[#E6E0D6] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-[11px] text-[#686058]">
                        Yunes: {order.yunesSyncId} ({order.yunesLatencyMs}ms)
                      </span>
                      {order.stoneMethod ? (
                        <span className="inline-flex items-center gap-1 rounded bg-[#F0FDF4] border border-[#15803D]/25 px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">
                          <CreditCard className="h-3 w-3" />
                          {order.stoneMethod}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#575049]">
                          <CreditCard className="h-3 w-3 text-[#686058]" />
                          Pagar na Stone na retirada
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-[#575049]">Total</span>
                      <span className="font-mono-num text-base font-bold text-[#181512]">
                        {formatBRL(order.totalAmount, 2)}
                      </span>
                      <FillTag variant="preencher" compact />
                    </div>
                  </div>

                  {/* Interactive Stage Progression */}
                  {order.status !== 'retirado-pago' && (
                    <div>
                      {order.status === 'pronto' && isPickingStone ? (
                        <div className="rounded-xl bg-[#F0FDF4] border border-[#15803D]/30 p-3 space-y-2">
                          <div className="text-[11px] font-semibold text-[#166534]">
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
                                className="rounded-lg bg-[#15803D] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] transition-colors"
                              >
                                {method}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setStonePickerOrderId(null)}
                              className="rounded-lg bg-white border border-[#E6E0D6] px-2.5 py-1.5 text-xs font-medium text-[#575049]"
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
                              ? 'bg-[#15803D] text-white hover:bg-[#166534]'
                              : order.status === 'no-forno'
                                ? 'bg-[#B82914] text-white hover:bg-[#99200E]'
                                : 'bg-[#181512] text-white hover:bg-[#2F2621]'
                          }`}
                        >
                          <span>{meta.nextAction}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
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
