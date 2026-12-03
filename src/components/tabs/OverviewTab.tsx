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
    <div className="rounded-xl border border-[#E6E0D6] bg-white px-4 py-3 shadow-lg text-xs">
      <div className="flex items-center justify-between gap-4 border-b border-[#E6E0D6] pb-2 mb-2">
        <span className="font-mono-num font-bold text-[#181512]">Horário {label}</span>
        {row.isPeakWindow && (
          <span className="rounded bg-[#FFFBEB] border border-[#F59E0B]/40 px-1.5 py-0.5 text-[10px] font-semibold text-[#8A4506]">
            Pico 19h–21h30
          </span>
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-6">
          <span className="text-[#575049]">Conversas WhatsApp</span>
          <span className="font-mono-num font-semibold text-[#181512]">
            {formatNumber(row.conversas)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-[#575049]">Pedidos de Retirada</span>
          <span className="font-mono-num font-semibold text-[#B82914]">
            {formatNumber(row.pedidos)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-[#575049]">Taxa de Conversão</span>
          <span className="font-mono-num font-semibold text-[#15803D]">
            {formatPercent(convRate)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6 pt-1 border-t border-[#EFECE6]">
          <span className="text-[#686058]">Receita estimada</span>
          <span className="font-mono-num font-semibold text-[#181512]">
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
      <section className="media-banner rounded-2xl bg-[#161311] text-white">
        <BannerMedia
          image="/assets/hero-oven-poster.webp"
          video="/assets/hero-oven-loop.mp4"
          position="right center"
        />
        <div className="relative px-6 py-8 sm:px-10 sm:py-12 lg:min-h-[340px] flex flex-col justify-between gap-10">
          <div className="max-w-xl">
            <p className="flex items-center gap-2 text-[13px] font-medium text-[#C2BBB0]">
              <span className="live-dot h-2 w-2 rounded-full bg-[#4ADE80]" aria-hidden="true" />
              {scenario.label}
            </p>
            <h2 className="mt-4 font-display font-bold leading-[1.02] tracking-tight">
              <span className="block text-2xl sm:text-3xl text-[#999186]">
                <span className="line-through decoration-[#F27B66]/70 decoration-2">
                  {beforeAfter.beforeResponseTime}
                </span>{' '}
                no WhatsApp manual
              </span>
              <span key={scenario.label} className="count-in mt-1 block text-5xl sm:text-7xl text-white">
                {beforeAfter.afterResponseTime.replace(/\s*média$/i, '')}
              </span>
            </h2>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-[#C2BBB0]">
              Tempo médio de resposta da IA, no mesmo número de sempre. O cliente monta o pedido, a
              cozinha recebe na Yunes e ele paga na Stone ao retirar.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <dl className="grid grid-cols-2 sm:flex gap-x-10 gap-y-4">
              <div>
                <dt className="text-xs text-[#999186]">Clientes atendidos</dt>
                <dd className="mt-1 font-display text-2xl font-bold tabular-nums">
                  {formatNumber(beforeAfter.contactsHandled)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#999186]">Receita recuperada</dt>
                <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-[#4ADE80]">
                  +{formatBRL(beforeAfter.recoveredRevenue)}
                </dd>
                <dd className="text-[11px] text-[#999186]">
                  ~{formatNumber(beforeAfter.recoveredOrdersEstimate)} retiradas salvas
                </dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => onNavigate('pedidos')}
              className="self-start sm:self-auto inline-flex items-center gap-2 rounded-lg bg-[#B82914] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#99200E] transition-colors"
            >
              Ver fila ao vivo <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* 4 Executive KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Pedidos de Retirada</span>
            <ShoppingBag className="h-4 w-4 text-[#B82914]" />
          </div>
          <div key={scenario.label} className="count-in mt-3 font-display text-3xl font-bold text-[#181512] font-mono-num">
            {formatNumber(kpis.pickupOrders)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="font-medium text-[#166534]">↑ {kpis.pickupOrdersDelta}</span>
            <span className="text-[#686058]">100% Balcão</span>
          </div>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Faturamento Balcão (Stone)</span>
            <CreditCard className="h-4 w-4 text-[#C26A0A]" />
          </div>
          <div key={scenario.label} className="count-in mt-3 font-display text-3xl font-bold text-[#181512] font-mono-num">
            {formatBRL(kpis.revenue)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#575049]">
              Ticket médio{' '}
              <strong className="font-mono-num text-[#181512]">
                {formatBRL(kpis.avgTicket, 2)}
              </strong>
            </span>
            <FillTag variant="preencher" compact />
          </div>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Resolvido pela IA</span>
            <Bot className="h-4 w-4 text-[#15803D]" />
          </div>
          <div key={scenario.label} className="count-in mt-3 font-display text-3xl font-bold text-[#181512] font-mono-num">
            {formatPercent(kpis.aiResolutionRate)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#575049]">
            <span>
              <strong className="font-mono-num text-[#181512]">
                {formatNumber(kpis.aiAutonomousCount)}
              </strong>{' '}
              conversas sem humano
            </span>
          </div>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Tempo Médio de Resposta</span>
            <Clock className="h-4 w-4 text-[#181512]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-[#181512] font-mono-num">
              {kpis.avgResponseSeconds}s
            </span>
            <span className="text-xs font-medium text-[#686058] line-through">4h antes</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#575049]">
            <span>
              p90 em{' '}
              <strong className="font-mono-num text-[#181512]">
                {kpis.p90ResponseSeconds}s
              </strong>
            </span>
            <span className="text-[#15803D] font-medium">Coexistência</span>
          </div>
        </div>
      </section>

      {/* Main Recharts Visualization: Conversas vs Pedidos Convertidos */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#B82914]" />
              <h2 className="font-display text-lg font-bold text-[#181512]">
                Conversas WhatsApp vs. Pedidos de Retirada por Horário
              </h2>
            </div>
            <p className="text-xs text-[#575049] mt-1">
              {scenario.periodCaption} • Destaque para o pico noturno (19h–21h30)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#575049]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#C26A0A]/35 border border-[#C26A0A]" />
              Conversas WhatsApp
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#575049]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#B82914]" />
              Pedidos Convertidos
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
                    <stop offset="5%" stopColor="#C26A0A" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#C26A0A" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D6" vertical={false} />
                <ReferenceArea
                  x1="19h"
                  x2="21h"
                  fill="#C26A0A"
                  fillOpacity={0.08}
                  strokeOpacity={0}
                />
                <XAxis
                  dataKey="hour"
                  tick={{ fill: '#575049', fontSize: 12 }}
                  axisLine={{ stroke: '#E6E0D6' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#575049', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<HourlyTrafficTooltip />} />
                <Area
                  type="monotone"
                  dataKey="conversas"
                  name="Conversas WhatsApp"
                  stroke="#C26A0A"
                  strokeWidth={2.5}
                  fill="url(#conversasFill)"
                />
                <Bar
                  dataKey="pedidos"
                  name="Pedidos de Retirada"
                  fill="#B82914"
                  radius={[6, 6, 0, 0]}
                  barSize={30}
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full rounded-xl bg-[#F7F5F0] animate-pulse" />
          )}
        </div>
      </section>

      {/* Bottom 2-Column Split: Smart Alerts Center + Operation Pulse */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Central de Alertas Inteligentes */}
        <div className="lg:col-span-7 editorial-card rounded-2xl p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E6E0D6]">
            <div>
              <h2 className="font-display text-lg font-bold text-[#181512]">
                Central de Alertas Inteligentes
              </h2>
              <p className="text-xs text-[#575049] mt-0.5">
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
                  onClick={() => setAlertFilter(pill.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    alertFilter === pill.id
                      ? 'bg-[#181512] text-white'
                      : 'bg-[#F7F5F0] text-[#575049] hover:bg-[#EFECE6]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#E6E0D6] mt-2">
            {filteredAlerts.map((alert) => {
              const badgeStyles =
                alert.severity === 'critico'
                  ? 'bg-[#FEF2F2] text-[#B82914] border-[#B82914]/25'
                  : alert.severity === 'acao-aprovacao'
                    ? 'bg-[#FFFBEB] text-[#8A4506] border-[#C26A0A]/30'
                    : 'bg-[#EFECE6] text-[#575049] border-[#D0C8BC]';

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
                        {alert.severity === 'critico' && <AlertTriangle className="h-3 w-3" />}
                        {alert.severity === 'acao-aprovacao' && <Flame className="h-3 w-3" />}
                        {alert.metricBadge}
                      </span>
                      <span className="font-mono-num text-[11px] text-[#686058]">
                        {alert.timestamp}
                      </span>
                      {alert.needsFill && <FillTag variant="preencher" compact />}
                      {alert.needsConfirm && <FillTag variant="confirmar" compact />}
                    </div>
                    <h3 className="text-sm font-semibold text-[#181512]">{alert.title}</h3>
                    <p className="text-xs text-[#575049] leading-relaxed">{alert.description}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(alert.targetTab)}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E6E0D6] bg-[#F7F5F0] px-3 py-2 text-xs font-semibold text-[#181512] hover:bg-[#181512] hover:text-white transition-colors"
                  >
                    {alert.actionLabel}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Pulso da Operação */}
        <div className="lg:col-span-5 editorial-card rounded-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-[#E6E0D6]">
            <div>
              <h2 className="font-display text-lg font-bold text-[#181512]">
                Pulso da Operação
              </h2>
              <p className="text-xs text-[#575049] mt-0.5">
                Feed cronológico em tempo real do agente
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F0FDF4] border border-[#15803D]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]">
              <CheckCircle2 className="h-3 w-3" />
              Ativo
            </span>
          </div>

          <div className="mt-4 space-y-4 overflow-y-auto max-h-[380px] pr-1">
            {pulseEvents.map((ev) => {
              const iconEl =
                ev.category === 'yunes' ? (
                  <Flame className="h-3.5 w-3.5 text-[#C26A0A]" />
                ) : ev.category === 'stone' ? (
                  <CreditCard className="h-3.5 w-3.5 text-[#15803D]" />
                ) : ev.category === 'repasse' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#B82914]" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5 text-[#181512]" />
                );

              return (
                <div key={ev.id} className="flex gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F7F5F0] border border-[#E6E0D6]">
                    {iconEl}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-[11px] text-[#686058]">{ev.time}</span>
                      <span className="rounded bg-[#EFECE6] px-1.5 py-0.5 text-[10px] font-medium text-[#575049]">
                        {ev.metaTag}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#181512] mt-0.5">{ev.title}</p>
                    <p className="text-xs text-[#575049] mt-0.5 leading-relaxed">{ev.detail}</p>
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
