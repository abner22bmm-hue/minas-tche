'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Clock, Flame, MessageSquareText, Percent, Receipt, Store } from 'lucide-react';
import { ScenarioDataset } from '@/types/dashboard';
import { formatBRL, formatNumber, formatPercent } from '@/lib/formatters';
import { CHART_AXIS_TICK, CHART_COLORS } from '@/lib/chartTheme';
import { FillTag } from '@/components/ui/FillTag';
import { useIsClient } from '@/components/ui/useIsClient';

interface InboundTabProps {
  scenario: ScenarioDataset;
}

interface InboundTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: {
      hour: string;
      pedidos: number;
      pedidosMediaTerQui: number;
      conversas: number;
      isPeakWindow?: boolean;
    };
  }>;
  label?: string;
}

function InboundComparisonTooltip({ active, payload, label }: InboundTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  const diffPercent =
    row.pedidosMediaTerQui > 0
      ? ((row.pedidos - row.pedidosMediaTerQui) / row.pedidosMediaTerQui) * 100
      : 0;

  return (
    <div className="rounded-xl border border-border-default bg-bg-raised px-4 py-3 shadow-floating text-xs">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2 mb-2">
        <span className="font-mono-num font-bold text-text-primary">Faixa {label}</span>
        {row.isPeakWindow && (
          <span className="rounded bg-accent-subtle px-1.5 py-0.5 text-[10px] font-semibold text-accent-text">
            Pico noturno
          </span>
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-5">
          <span className="text-text-secondary">Pedidos ({label})</span>
          <span className="font-mono-num font-bold text-accent-text">
            {formatNumber(row.pedidos)} retiradas
          </span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="text-text-secondary">Média Ter–Qui</span>
          <span className="font-mono-num font-semibold text-text-secondary">
            {formatNumber(row.pedidosMediaTerQui)} retiradas
          </span>
        </div>
        <div className="flex items-center justify-between gap-5 pt-1 border-t border-border-subtle">
          <span className="text-text-secondary">Pressão de pico</span>
          <span className="font-mono-num font-semibold text-warning-text">
            +{diffPercent.toFixed(0)}%
          </span>
        </div>
      </div>
    </div>
  );
}

const FUNNEL_BAR_COLORS = [
  'bg-text-primary',
  'bg-text-primary',
  'bg-chart-4',
  'bg-chart-1',
  'bg-chart-3',
] as const;

export function InboundTab({ scenario }: InboundTabProps) {
  const isClient = useIsClient();
  const { inbound, kpis } = scenario;

  return (
    <div className="space-y-6">
      {/* 4 Inbound KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Volume de contatos WhatsApp</span>
            <MessageSquareText className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatNumber(inbound.totalContacts)}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Base realista (~300 clientes nas sextas em Uberlândia)
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Tempo médio e p90 de resposta</span>
            <Clock className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-success-text font-mono-num">
              {kpis.avgResponseSeconds}s
            </span>
            <span className="font-mono-num text-xs font-semibold text-text-secondary">
              / p90 {kpis.p90ResponseSeconds}s
            </span>
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Antes: <strong className="text-accent-text">até 4h de espera</strong> sem IA
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Taxa de conversão em retirada</span>
            <Percent className="h-4 w-4 text-accent-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-accent-text font-mono-num">
            {formatPercent(inbound.conversionRate)}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            <strong className="font-mono-num text-text-primary">
              {formatNumber(kpis.pickupOrders)}
            </strong>{' '}
            pedidos enviados p/ Yunes
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Ticket médio retirada</span>
            <Receipt className="h-4 w-4 text-text-primary" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="font-display text-3xl font-bold text-text-primary font-mono-num">
              {formatBRL(inbound.avgTicket, 2)}
            </span>
            <FillTag variant="preencher" compact />
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Pagamento exclusivo na Stone no balcão
          </p>
        </div>
      </section>

      {/* Hourly Orders Comparison Chart + Funnel */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 editorial-card rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-accent-text" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-text-primary">
                  Pedidos por horário — pico de sexta vs. média Ter–Qui
                </h2>
              </div>
              <p className="text-xs text-text-secondary mt-1">
                Entre 19h e 21h o volume mais que dobra — exatamente onde o WhatsApp manual travava.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs shrink-0">
              <span className="inline-flex items-center gap-1.5 text-text-secondary">
                <span className="h-2.5 w-2.5 rounded-sm bg-chart-1" />
                {scenario.shortLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 text-text-secondary">
                <span className="h-2.5 w-2.5 rounded-sm bg-chart-5" />
                Média Ter–Qui
              </span>
            </div>
          </div>

          <div className="h-[310px] w-full">
            {isClient ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={inbound.hourlySeries}
                  margin={{ top: 10, right: 8, left: -14, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
                  <ReferenceArea
                    x1="19h"
                    x2="21h"
                    fill={CHART_COLORS.series1}
                    fillOpacity={0.07}
                    strokeOpacity={0}
                  />
                  <XAxis
                    dataKey="hour"
                    tick={CHART_AXIS_TICK}
                    axisLine={{ stroke: CHART_COLORS.grid }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={CHART_AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<InboundComparisonTooltip />} />
                  <Bar
                    dataKey="pedidos"
                    name={scenario.shortLabel}
                    fill={CHART_COLORS.series1}
                    radius={[6, 6, 0, 0]}
                    barSize={22}
                  />
                  <Bar
                    dataKey="pedidosMediaTerQui"
                    name="Média Ter–Qui"
                    fill={CHART_COLORS.series5}
                    radius={[6, 6, 0, 0]}
                    barSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-xl bg-bg-subtle" />
            )}
          </div>
        </div>

        {/* Funil do atendimento receptivo */}
        <div className="xl:col-span-5 editorial-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-border-subtle">
              <div>
                <h2 className="font-display text-lg font-bold text-text-primary">
                  Funil do atendimento receptivo
                </h2>
                <p className="text-xs text-text-secondary mt-0.5">
                  Do primeiro &ldquo;Oi&rdquo; no WhatsApp até o pagamento na Stone
                </p>
              </div>
              <Store className="h-4 w-4 text-success-text" aria-hidden="true" />
            </div>

            <div className="mt-4 space-y-4">
              {inbound.funnel.map((stage, idx) => (
                <div key={stage.step} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-text-primary">{stage.step}</span>
                    <div className="flex items-baseline gap-2 shrink-0">
                      <span className="font-mono-num text-sm font-bold text-text-primary">
                        {formatNumber(stage.count)}
                      </span>
                      <span className="font-mono-num text-[11px] font-medium text-text-muted">
                        ({formatPercent(stage.percentage)})
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-bg-subtle overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        FUNNEL_BAR_COLORS[idx] ?? 'bg-text-primary'
                      }`}
                      style={{ width: `${stage.percentage}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-text-secondary">{stage.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Mix de pedidos simulado */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-border-subtle">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold text-text-primary">
                Mix simulado de pedidos (retirada no balcão)
              </h2>
              <FillTag
                variant="preencher"
                hint="Sabores, combos e preços reais do cardápio serão preenchidos com Geison e Lucas."
              />
            </div>
            <p className="text-xs text-text-secondary mt-0.5">
              Base ilustrativa para calibrar cardápio de IA, bordas e sugestões de bebidas no WhatsApp.
            </p>
          </div>
          <FillTag
            variant="confirmar"
            hint="Confirmar se o rodízio presencial também será lançado na Yunes ou tratado fora do mix de retirada."
          />
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-subtle text-[11px] text-text-muted">
                <th className="py-2.5 pr-4 font-semibold">Categoria</th>
                <th className="py-2.5 px-4 font-semibold">Exemplos simulados</th>
                <th className="py-2.5 px-4 font-semibold text-right">Pedidos</th>
                <th className="py-2.5 px-4 font-semibold text-right">Participação</th>
                <th className="py-2.5 pl-4 font-semibold text-right">Preço médio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle text-sm">
              {inbound.menuMix.map((row) => (
                <tr key={row.category} className="hover:bg-bg-subtle/60 transition-colors">
                  <td className="py-3.5 pr-4 align-top">
                    <div className="font-semibold text-text-primary">{row.category}</div>
                    {row.note && (
                      <div className="text-[11px] text-text-muted mt-0.5">{row.note}</div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-text-secondary align-top max-w-md">
                    {row.exampleItems}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-text-primary align-top">
                    {formatNumber(row.ordersCount)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num text-text-secondary align-top">
                    {formatPercent(row.sharePercent)}
                  </td>
                  <td className="py-3.5 pl-4 text-right align-top">
                    <div className="inline-flex items-center gap-1.5">
                      <span className="font-mono-num font-semibold text-text-primary">
                        {formatBRL(row.avgPrice, 2)}
                      </span>
                      {row.needsFill && <FillTag variant="preencher" compact />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
