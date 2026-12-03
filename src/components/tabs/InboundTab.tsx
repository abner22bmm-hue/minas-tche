'use client';

import React, { useMemo } from 'react';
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
import { BannerMedia } from '@/components/ui/BannerMedia';
import { FillTag } from '@/components/ui/FillTag';
import { AccessibleChart } from '@/components/ui/AccessibleChart';
import { EmptyState } from '@/components/ui/StateFeedback';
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

  const peakHour = useMemo(() => {
    return inbound.hourlySeries.reduce(
      (best, row) => (row.pedidos > best.pedidos ? row : best),
      inbound.hourlySeries[0]
    );
  }, [inbound.hourlySeries]);

  const tableRows = useMemo(
    () =>
      inbound.hourlySeries.map((row) => {
        const diff =
          row.pedidosMediaTerQui > 0
            ? Math.round(((row.pedidos - row.pedidosMediaTerQui) / row.pedidosMediaTerQui) * 100)
            : 0;
        return {
          hour: row.isPeakWindow ? `${row.hour} (pico)` : row.hour,
          pedidos: formatNumber(row.pedidos),
          media: formatNumber(row.pedidosMediaTerQui),
          diff: `+${diff}%`,
        };
      }),
    [inbound.hourlySeries]
  );

  return (
    <div className="space-y-6">
      {/* 1 Destaque principal: Banner editorial de Atendimento (textura basalto até geração de mídia Flow) */}
      <section className="media-banner rounded-2xl bg-bg-rail text-rail-text p-6 lg:p-8 lg:min-h-[210px] border border-rail-border flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <BannerMedia textureOnly />
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-rail-raised border border-rail-border-strong px-2.5 py-1 text-[11px] font-semibold text-rail-warning">
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
              Receptivo WhatsApp · {scenario.shortLabel}
            </span>
            <FillTag variant="preencher" onDark compact />
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-text-on-solid">
            Do primeiro &ldquo;oi&rdquo; ao pedido na Yunes sem fila de 4 horas.
          </h2>
          <p className="text-xs sm:text-sm text-rail-text-secondary leading-relaxed">
            A IA atende picos simultâneos no mesmo número oficial da Minas Tchê, esclarece que é
            100% retirada no balcão com pagamento na Stone e monta pizzas meio-a-meio com bordas e
            observações.
          </p>
        </div>

        <div className="rounded-xl bg-rail-surface/85 backdrop-blur-md border border-rail-border-strong px-5 py-3.5 shrink-0">
          <div className="text-[11px] text-rail-text-muted">Horário mais forte</div>
          <div className="font-mono-num text-2xl font-bold text-text-on-solid mt-0.5">
            {peakHour?.hour ?? '20h'} · {formatNumber(peakHour?.pedidos ?? 0)} retiradas
          </div>
          <div className="text-[11px] text-rail-success mt-0.5">
            Resposta em {kpis.avgResponseSeconds}s (p90 {kpis.p90ResponseSeconds}s)
          </div>
        </div>
      </section>

      {/* 4 KPIs de Atendimento */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Contatos no WhatsApp</span>
            <MessageSquareText className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatNumber(inbound.totalContacts)}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Base realista (~300 clientes nas sextas em Uberlândia)
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Tempo médio e p90</span>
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

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Conversão em retirada</span>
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

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Ticket médio de retirada</span>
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

      {/* Gráfico comparativo acessível + Funil */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7">
          <AccessibleChart
            id="inbound-hourly-chart"
            title="Pedidos por horário — pico de sexta vs. média Ter–Qui"
            conclusion="Entre 19h e 21h o volume mais que dobra frente à média da semana — exatamente onde o atendimento manual travava."
            icon={<Flame className="h-4 w-4 text-accent-text" aria-hidden="true" />}
            ariaDescription={`Gráfico de barras comparando pedidos de retirada por hora em ${scenario.label} versus média de terça a quinta-feira.`}
            heightClass="h-[310px]"
            isLoading={!isClient}
            isEmpty={inbound.hourlySeries.length === 0}
            legend={
              <>
                <span className="inline-flex items-center gap-1.5 text-text-secondary">
                  <span className="h-2.5 w-2.5 rounded-sm bg-chart-1" />
                  {scenario.shortLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 text-text-secondary">
                  <span className="h-2.5 w-2.5 rounded-sm bg-chart-5" />
                  Média Ter–Qui
                </span>
              </>
            }
            tableColumns={[
              { key: 'hour', label: 'Faixa horária' },
              { key: 'pedidos', label: scenario.shortLabel, align: 'right' },
              { key: 'media', label: 'Média Ter–Qui', align: 'right' },
              { key: 'diff', label: 'Variação', align: 'right' },
            ]}
            tableRows={tableRows}
          >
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
                <YAxis tick={CHART_AXIS_TICK} axisLine={false} tickLine={false} />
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
          </AccessibleChart>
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
                  Do primeiro &ldquo;oi&rdquo; no WhatsApp até o pagamento na Stone
                </p>
              </div>
              <Store className="h-4 w-4 text-success-text" aria-hidden="true" />
            </div>

            {inbound.funnel.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  compact
                  title="Sem dados no funil"
                  description="Nenhuma conversa contabilizada neste recorte."
                />
              </div>
            ) : (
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
            )}
          </div>
        </div>
      </section>

      {/* Mix de pedidos simulado */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-border-subtle">
          <div>
            <div className="flex flex-wrap items-center gap-2">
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

        {inbound.menuMix.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              compact
              title="Mix de cardápio ainda não carregado"
              description="Cadastre os sabores e combos da Minas Tchê para visualizar a distribuição."
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-bg-subtle border-b border-border-subtle text-xs text-text-secondary">
                  <th scope="col" className="py-2.5 px-3 font-semibold rounded-tl-lg">Categoria</th>
                  <th scope="col" className="py-2.5 px-4 font-semibold">Exemplos simulados</th>
                  <th scope="col" className="py-2.5 px-4 font-semibold text-right">Pedidos</th>
                  <th scope="col" className="py-2.5 px-4 font-semibold text-right">Participação</th>
                  <th scope="col" className="py-2.5 px-3 font-semibold text-right rounded-tr-lg">Preço médio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-sm">
                {inbound.menuMix.map((row) => (
                  <tr key={row.category} className="hover:bg-bg-subtle/60 transition-colors">
                    <td className="py-3.5 px-3 align-top">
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
                    <td className="py-3.5 px-3 text-right align-top">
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
        )}
      </section>
    </div>
  );
}
