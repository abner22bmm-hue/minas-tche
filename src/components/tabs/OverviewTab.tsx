'use client';

import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  MessageSquare,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import {
  AlertSeverity,
  OperationPulseEvent,
  ScenarioDataset,
  SmartAlert,
  TabKey,
} from '@/types/dashboard';
import { formatBRL, formatNumber, formatPercent } from '@/lib/formatters';
import { CHART_AXIS_TICK, CHART_COLORS } from '@/lib/chartTheme';
import { FillTag } from '@/components/ui/FillTag';
import { BannerMedia } from '@/components/ui/BannerMedia';
import { useIsClient } from '@/components/ui/useIsClient';

interface OverviewTabProps {
  scenario: ScenarioDataset;
  alerts: SmartAlert[];
  pulseEvents: OperationPulseEvent[];
  pendingPurchasesCount: number;
  openHandoffsCount: number;
  onNavigate: (tab: TabKey) => void;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    dataKey?: string;
    payload?: {
      hour: string;
      conversas: number;
      pedidos: number;
      receitaEstimada: number;
      isPeakWindow?: boolean;
    };
  }>;
  label?: string;
}

function HourlyTrafficTooltip({ active, payload, label }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  const convRate = row.conversas > 0 ? (row.pedidos / row.conversas) * 100 : 0;

  return (
    <div className="rounded-xl border border-border-default bg-bg-raised px-4 py-3 shadow-floating text-xs">
      <div className="flex items-center justify-between gap-4 border-b border-border-subtle pb-2 mb-2">
        <span className="font-mono-num font-bold text-text-primary">Horário {label}</span>
        {row.isPeakWindow && (
          <span className="rounded bg-warning-subtle border border-warning-graphic/35 px-1.5 py-0.5 text-[10px] font-semibold text-warning-text">
            Pico 19h–21h30
          </span>
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-6">
          <span className="text-text-secondary">Conversas WhatsApp</span>
          <span className="font-mono-num font-semibold text-text-primary">
            {formatNumber(row.conversas)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-text-secondary">Pedidos de retirada</span>
          <span className="font-mono-num font-semibold text-accent-text">
            {formatNumber(row.pedidos)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-text-secondary">Taxa de conversão</span>
          <span className="font-mono-num font-semibold text-success-text">
            {formatPercent(convRate)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6 pt-1 border-t border-border-subtle">
          <span className="text-text-secondary">Receita estimada</span>
          <span className="font-mono-num font-semibold text-text-primary">
            {formatBRL(row.receitaEstimada)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function OverviewTab({
  scenario,
  alerts,
  pulseEvents,
  pendingPurchasesCount,
  openHandoffsCount,
  onNavigate,
}: OverviewTabProps) {
  const isClient = useIsClient();
  const [alertFilter, setAlertFilter] = useState<'todos' | AlertSeverity>('todos');

  const computedAlerts = useMemo(() => {
    return alerts.map((a) => {
      if (a.id === 'alt-1') {
        return {
          ...a,
          title:
            pendingPurchasesCount > 0
              ? `${pendingPurchasesCount} sugestões de compra aguardando aprovação (Geison / Lucas)`
              : 'Todas as sugestões de compra do turno já foram decididas',
          metricBadge:
            pendingPurchasesCount > 0 ? `${pendingPurchasesCount} pendentes` : 'Decidido',
        };
      }
      if (a.id === 'alt-3') {
        return {
          ...a,
          title:
            openHandoffsCount > 0
              ? `${openHandoffsCount} repasses aguardando atendente no balcão (mesmo número)`
              : 'Nenhum repasse aberto no momento — fila limpa no balcão',
          metricBadge: `${openHandoffsCount} abertos`,
        };
      }
      return a;
    });
  }, [alerts, pendingPurchasesCount, openHandoffsCount]);

  const filteredAlerts = useMemo(() => {
    if (alertFilter === 'todos') return computedAlerts;
    return computedAlerts.filter((item) => item.severity === alertFilter);
  }, [alertFilter, computedAlerts]);

  const { beforeAfter, kpis, inbound } = scenario;

  return (
    <div className="space-y-6">
      {/* Destaque principal: Antes vs Agora sobre o forno em loop */}
      <section className="media-banner rounded-2xl bg-bg-rail text-rail-text">
        <BannerMedia
          image="/assets/hero-oven-poster.webp"
          video="/assets/hero-oven-loop.mp4"
          position="right center"
        />
        <div className="relative px-6 py-8 sm:px-10 sm:py-12 lg:min-h-[340px] flex flex-col justify-between gap-10">
          <div className="max-w-xl">
            <p className="flex items-center gap-2 text-[13px] font-medium text-rail-text-secondary">
              <span className="live-dot h-2 w-2 rounded-full bg-rail-success" aria-hidden="true" />
              {scenario.label}
            </p>
            <h2 className="mt-4 font-display font-bold leading-[1.02] tracking-tight">
              <span className="block text-2xl sm:text-3xl text-rail-text-muted">
                <span className="line-through decoration-rail-accent/80 decoration-2">
                  {beforeAfter.beforeResponseTime}
                </span>{' '}
                no WhatsApp manual
              </span>
              <span key={scenario.label} className="count-in mt-1 block text-5xl sm:text-7xl text-text-on-solid">
                {beforeAfter.afterResponseTime.replace(/\s*média$/i, '')}
              </span>
            </h2>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-rail-text-secondary">
              Tempo médio de resposta da IA, no mesmo número de sempre. O cliente monta o pedido, a
              cozinha recebe na Yunes e ele paga na Stone ao retirar.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <dl className="grid grid-cols-2 sm:flex gap-x-10 gap-y-4">
              <div>
                <dt className="text-xs text-rail-text-muted">Clientes atendidos</dt>
                <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-text-on-solid">
                  {formatNumber(beforeAfter.contactsHandled)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-rail-text-muted">Receita recuperada</dt>
                <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-rail-success">
                  +{formatBRL(beforeAfter.recoveredRevenue)}
                </dd>
                <dd className="text-[11px] text-rail-text-muted">
                  ~{formatNumber(beforeAfter.recoveredOrdersEstimate)} retiradas salvas
                </dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => onNavigate('pedidos')}
              className="self-start sm:self-auto inline-flex items-center gap-2 rounded-lg bg-accent-solid px-4 py-2.5 text-sm font-semibold text-text-on-solid hover:bg-accent-solid-hover transition-colors"
            >
              Ver fila ao vivo <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* 4 Executive KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Pedidos de retirada</span>
            <ShoppingBag className="h-4 w-4 text-accent-text" aria-hidden="true" />
          </div>
          <div key={scenario.label} className="count-in mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatNumber(kpis.pickupOrders)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="font-medium text-success-text">↑ {kpis.pickupOrdersDelta}</span>
            <span className="text-text-muted">100% balcão</span>
          </div>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Faturamento balcão (Stone)</span>
            <CreditCard className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
          </div>
          <div key={scenario.label} className="count-in mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatBRL(kpis.revenue)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-text-secondary">
              Ticket médio{' '}
              <strong className="font-mono-num text-text-primary">
                {formatBRL(kpis.avgTicket, 2)}
              </strong>
            </span>
            <FillTag variant="preencher" compact />
          </div>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Resolvido pela IA</span>
            <Bot className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div key={scenario.label} className="count-in mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatPercent(kpis.aiResolutionRate)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
            <span>
              <strong className="font-mono-num text-text-primary">
                {formatNumber(kpis.aiAutonomousCount)}
              </strong>{' '}
              conversas sem humano
            </span>
          </div>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Tempo médio de resposta</span>
            <Clock className="h-4 w-4 text-text-primary" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-text-primary font-mono-num">
              {kpis.avgResponseSeconds}s
            </span>
            <span className="text-xs font-medium text-text-muted line-through">4h antes</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
            <span>
              p90 em{' '}
              <strong className="font-mono-num text-text-primary">
                {kpis.p90ResponseSeconds}s
              </strong>
            </span>
            <span className="text-success-text font-medium">Coexistência</span>
          </div>
        </div>
      </section>

      {/* Main Recharts Visualization: Conversas vs Pedidos Convertidos */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-accent-text" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-text-primary">
                Conversas WhatsApp vs. pedidos de retirada por horário
              </h2>
            </div>
            <p className="text-xs text-text-secondary mt-1">
              {scenario.periodCaption} • Destaque para o pico noturno (19h–21h30)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-text-secondary">
              <span className="h-2.5 w-2.5 rounded-sm bg-chart-4/35 border border-chart-4" />
              Conversas WhatsApp
            </span>
            <span className="inline-flex items-center gap-1.5 text-text-secondary">
              <span className="h-2.5 w-2.5 rounded-sm bg-chart-1" />
              Pedidos convertidos
            </span>
          </div>
        </div>

        <div className="h-[310px] w-full">
          {isClient ? (
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart
                data={inbound.hourlySeries}
                margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="conversasFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART_COLORS.series4} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={CHART_COLORS.series4} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
                <ReferenceArea
                  x1="19h"
                  x2="21h"
                  fill={CHART_COLORS.series4}
                  fillOpacity={0.09}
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
                <Tooltip content={<HourlyTrafficTooltip />} />
                <Area
                  type="monotone"
                  dataKey="conversas"
                  name="Conversas WhatsApp"
                  stroke={CHART_COLORS.series4}
                  strokeWidth={2.5}
                  fill="url(#conversasFill)"
                />
                <Bar
                  dataKey="pedidos"
                  name="Pedidos de retirada"
                  fill={CHART_COLORS.series1}
                  radius={[6, 6, 0, 0]}
                  barSize={30}
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full rounded-xl bg-bg-subtle" />
          )}
        </div>
      </section>

      {/* Bottom 2-Column Split: Smart Alerts Center + Operation Pulse */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Central de alertas inteligentes */}
        <div className="lg:col-span-7 editorial-card rounded-2xl p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-subtle">
            <div>
              <h2 className="font-display text-lg font-bold text-text-primary">
                Central de alertas inteligentes
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Priorização automática com atalho direto para decisão
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'acao-aprovacao', label: 'Geison/Lucas' },
                  { id: 'critico', label: 'Críticos' },
                  { id: 'atencao', label: 'Atenção' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={alertFilter === pill.id}
                  onClick={() => setAlertFilter(pill.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    alertFilter === pill.id
                      ? 'bg-text-primary text-bg-page'
                      : 'bg-bg-subtle text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-border-subtle mt-2">
            {filteredAlerts.map((alert) => {
              const badgeStyles =
                alert.severity === 'critico'
                  ? 'bg-danger-subtle text-danger-text border-danger-solid/30'
                  : alert.severity === 'acao-aprovacao'
                    ? 'bg-warning-subtle text-warning-text border-warning-graphic/35'
                    : 'bg-bg-subtle text-text-secondary border-border-default';

              return (
                <div
                  key={alert.id}
                  className="py-4 first:pt-3 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${badgeStyles}`}
                      >
                        {alert.severity === 'critico' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                        {alert.severity === 'acao-aprovacao' && <Flame className="h-3 w-3" aria-hidden="true" />}
                        {alert.metricBadge}
                      </span>
                      <span className="font-mono-num text-[11px] text-text-muted">
                        {alert.timestamp}
                      </span>
                      {alert.needsFill && <FillTag variant="preencher" compact />}
                      {alert.needsConfirm && <FillTag variant="confirmar" compact />}
                    </div>
                    <h3 className="text-sm font-semibold text-text-primary">{alert.title}</h3>
                    <p className="text-xs text-text-secondary leading-relaxed">{alert.description}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(alert.targetTab)}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-default bg-bg-subtle px-3 py-2 text-xs font-semibold text-text-primary hover:bg-text-primary hover:text-bg-page transition-colors"
                  >
                    {alert.actionLabel}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Pulso da operação */}
        <div className="lg:col-span-5 editorial-card rounded-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-border-subtle">
            <div>
              <h2 className="font-display text-lg font-bold text-text-primary">
                Pulso da operação
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Feed cronológico em tempo real do agente
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-success-subtle border border-success-solid/30 px-2.5 py-0.5 text-[11px] font-semibold text-success-text">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Ativo
            </span>
          </div>

          <div className="mt-4 space-y-4 overflow-y-auto max-h-[380px] pr-1">
            {pulseEvents.map((ev) => {
              const iconEl =
                ev.category === 'yunes' ? (
                  <Flame className="h-3.5 w-3.5 text-warning-graphic" aria-hidden="true" />
                ) : ev.category === 'stone' ? (
                  <CreditCard className="h-3.5 w-3.5 text-success-text" aria-hidden="true" />
                ) : ev.category === 'repasse' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-danger-text" aria-hidden="true" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5 text-text-primary" aria-hidden="true" />
                );

              return (
                <div key={ev.id} className="flex gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-bg-subtle border border-border-subtle">
                    {iconEl}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-[11px] text-text-muted">{ev.time}</span>
                      <span className="rounded bg-bg-subtle border border-border-subtle px-1.5 py-0.5 text-[10px] font-medium text-text-secondary">
                        {ev.metaTag}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-text-primary mt-0.5">{ev.title}</p>
                    <p className="text-xs text-text-secondary mt-0.5 leading-relaxed">{ev.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
