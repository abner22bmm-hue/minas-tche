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
    <div className="rounded-xl border border-[#E6DDD0] bg-white px-4 py-3 shadow-lg text-xs">
      <div className="flex items-center justify-between gap-4 border-b border-[#E6DDD0] pb-2 mb-2">
        <span className="font-mono-num font-bold text-[#1A1512]">Horário {label}</span>
        {row.isPeakWindow && (
          <span className="rounded bg-[#FFFBEB] border border-[#F59E0B]/40 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
            Pico 19h–21h30
          </span>
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-6">
          <span className="text-[#5C524B]">Conversas WhatsApp</span>
          <span className="font-mono-num font-semibold text-[#1A1512]">
            {formatNumber(row.conversas)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-[#5C524B]">Pedidos de Retirada</span>
          <span className="font-mono-num font-semibold text-[#C81E1E]">
            {formatNumber(row.pedidos)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-[#5C524B]">Taxa de Conversão</span>
          <span className="font-mono-num font-semibold text-[#15803D]">
            {formatPercent(convRate)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-6 pt-1 border-t border-[#F3ECE1]">
          <span className="text-[#84786E]">Receita estimada [PREENCHER]</span>
          <span className="font-mono-num font-semibold text-[#1A1512]">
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
      {/* Executive Before vs Now Impact Block for Geison */}
      <section className="editorial-card rounded-2xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Before column */}
          <div className="lg:col-span-5 bg-[#F3ECE1] p-6 border-b lg:border-b-0 lg:border-r border-[#E6DDD0] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-widest text-[#84786E]">
                  Operação Anterior (WhatsApp Manual)
                </span>
                <span className="rounded bg-[#E6DDD0] px-2 py-0.5 text-[11px] font-semibold text-[#5C524B]">
                  Cenário Real Relatado
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-3">
                <span className="font-display text-3xl sm:text-4xl font-bold text-[#1A1512] tabular-nums">
                  {beforeAfter.beforeResponseTime}
                </span>
                <span className="text-xs font-medium text-[#A31616]">
                  no pico da sexta-feira
                </span>
              </div>
              <p className="mt-2.5 text-sm text-[#5C524B] leading-relaxed">
                Com ~300 clientes chamando no mesmo número, a fila de mensagens travava o balcão e
                derrubava conversões de retirada justamente nos horários mais rentáveis.
              </p>
            </div>
            <div className="mt-5 pt-4 border-t border-[#E6DDD0] flex items-center justify-between text-xs text-[#5C524B]">
              <span>Regra operacional preservada:</span>
              <span className="font-semibold text-[#1A1512]">0% delivery • Só balcão + Stone</span>
            </div>
          </div>

          {/* Now column */}
          <div className="lg:col-span-7 bg-white p-6 flex flex-col justify-between border-t-4 lg:border-t-0 lg:border-l-4 border-[#C81E1E]">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-widest text-[#C81E1E]">
                  Agora • Central IA Minas Tchê ({scenario.shortLabel})
                </span>
                <FillTag
                  variant="preencher"
                  hint="Estimativa de receita recuperada calculada sobre ticket médio ~R$ 90 [PREENCHER]."
                />
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="text-xs text-[#84786E]">Resposta média IA</div>
                  <div className="font-display text-3xl font-bold text-[#15803D] mt-0.5 tabular-nums">
                    {beforeAfter.afterResponseTime}
                  </div>
                  <div className="font-mono-num text-[11px] text-[#5C524B] mt-0.5">
                    {beforeAfter.afterP90Time}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#84786E]">Clientes atendidos</div>
                  <div className="font-display text-3xl font-bold text-[#1A1512] mt-0.5 tabular-nums">
                    {formatNumber(beforeAfter.contactsHandled)}
                  </div>
                  <div className="text-[11px] text-[#5C524B] mt-0.5">
                    no mesmo WhatsApp
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#84786E]">Receita recuperada est.</div>
                  <div className="font-display text-3xl font-bold text-[#C81E1E] mt-0.5 tabular-nums">
                    {formatBRL(beforeAfter.recoveredRevenue)}
                  </div>
                  <div className="text-[11px] text-[#5C524B] mt-0.5">
                    ~{formatNumber(beforeAfter.recoveredOrdersEstimate)} retiradas salvas
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[#E6DDD0] flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#5C524B]">
                IA coleta sabor meio-a-meio, borda e horário de retirada → envia p/ Yunes → cliente paga na Stone no balcão.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('pedidos')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C81E1E] hover:text-[#A31616] transition-colors"
              >
                Ver fila ao vivo <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Executive KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C524B]">
            <span>Pedidos de Retirada</span>
            <ShoppingBag className="h-4 w-4 text-[#C81E1E]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#1A1512] font-mono-num">
            {formatNumber(kpis.pickupOrders)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="font-medium text-[#15803D]">{kpis.pickupOrdersDelta}</span>
            <span className="text-[#84786E]">100% Balcão</span>
          </div>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C524B]">
            <span>Faturamento Balcão (Stone)</span>
            <CreditCard className="h-4 w-4 text-[#D97706]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#1A1512] font-mono-num">
            {formatBRL(kpis.revenue)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#5C524B]">
              Ticket médio{' '}
              <strong className="font-mono-num text-[#1A1512]">
                {formatBRL(kpis.avgTicket, 2)}
              </strong>
            </span>
            <FillTag variant="preencher" compact />
          </div>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C524B]">
            <span>Resolvido pela IA</span>
            <Bot className="h-4 w-4 text-[#15803D]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#15803D] font-mono-num">
            {formatPercent(kpis.aiResolutionRate)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#5C524B]">
            <span>
              <strong className="font-mono-num text-[#1A1512]">
                {formatNumber(kpis.aiAutonomousCount)}
              </strong>{' '}
              conversas sem humano
            </span>
          </div>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C524B]">
            <span>Tempo Médio de Resposta</span>
            <Clock className="h-4 w-4 text-[#1A1512]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-[#1A1512] font-mono-num">
              {kpis.avgResponseSeconds}s
            </span>
            <span className="text-xs font-medium text-[#84786E] line-through">4h antes</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#5C524B]">
            <span>
              p90 em{' '}
              <strong className="font-mono-num text-[#1A1512]">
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
              <TrendingUp className="h-4 w-4 text-[#C81E1E]" />
              <h2 className="font-display text-lg font-bold text-[#1A1512]">
                Conversas WhatsApp vs. Pedidos de Retirada por Horário
              </h2>
            </div>
            <p className="text-xs text-[#5C524B] mt-1">
              {scenario.periodCaption} • Destaque para o pico noturno (19h–21h30)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#5C524B]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#D97706]/35 border border-[#D97706]" />
              Conversas WhatsApp
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#5C524B]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#C81E1E]" />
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
                    <stop offset="5%" stopColor="#D97706" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#D97706" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E6DDD0" vertical={false} />
                <ReferenceArea
                  x1="19h"
                  x2="21h"
                  fill="#D97706"
                  fillOpacity={0.08}
                  strokeOpacity={0}
                />
                <XAxis
                  dataKey="hour"
                  tick={{ fill: '#5C524B', fontSize: 12 }}
                  axisLine={{ stroke: '#E6DDD0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#5C524B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<HourlyTrafficTooltip />} />
                <Area
                  type="monotone"
                  dataKey="conversas"
                  name="Conversas WhatsApp"
                  stroke="#D97706"
                  strokeWidth={2.5}
                  fill="url(#conversasFill)"
                />
                <Bar
                  dataKey="pedidos"
                  name="Pedidos de Retirada"
                  fill="#C81E1E"
                  radius={[6, 6, 0, 0]}
                  barSize={30}
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full rounded-xl bg-[#FAF6F0] animate-pulse" />
          )}
        </div>
      </section>

      {/* Bottom 2-Column Split: Smart Alerts Center + Operation Pulse */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Central de Alertas Inteligentes */}
        <div className="lg:col-span-7 editorial-card rounded-2xl p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E6DDD0]">
            <div>
              <h2 className="font-display text-lg font-bold text-[#1A1512]">
                Central de Alertas Inteligentes
              </h2>
              <p className="text-xs text-[#5C524B] mt-0.5">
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
                      ? 'bg-[#1A1512] text-white'
                      : 'bg-[#FAF6F0] text-[#5C524B] hover:bg-[#F3ECE1]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#E6DDD0] mt-2">
            {filteredAlerts.map((alert) => {
              const badgeStyles =
                alert.severity === 'critico'
                  ? 'bg-[#FEF2F2] text-[#C81E1E] border-[#C81E1E]/25'
                  : alert.severity === 'acao-aprovacao'
                    ? 'bg-[#FFFBEB] text-[#B45309] border-[#D97706]/30'
                    : 'bg-[#F3ECE1] text-[#5C524B] border-[#D5C8B6]';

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
                      <span className="font-mono-num text-[11px] text-[#84786E]">
                        {alert.timestamp}
                      </span>
                      {alert.needsFill && <FillTag variant="preencher" compact />}
                      {alert.needsConfirm && <FillTag variant="confirmar" compact />}
                    </div>
                    <h3 className="text-sm font-semibold text-[#1A1512]">{alert.title}</h3>
                    <p className="text-xs text-[#5C524B] leading-relaxed">{alert.description}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(alert.targetTab)}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E6DDD0] bg-[#FAF6F0] px-3 py-2 text-xs font-semibold text-[#1A1512] hover:bg-[#1A1512] hover:text-white transition-colors"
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
          <div className="flex items-center justify-between pb-4 border-b border-[#E6DDD0]">
            <div>
              <h2 className="font-display text-lg font-bold text-[#1A1512]">
                Pulso da Operação
              </h2>
              <p className="text-xs text-[#5C524B] mt-0.5">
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
                  <Flame className="h-3.5 w-3.5 text-[#D97706]" />
                ) : ev.category === 'stone' ? (
                  <CreditCard className="h-3.5 w-3.5 text-[#15803D]" />
                ) : ev.category === 'repasse' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#C81E1E]" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5 text-[#1A1512]" />
                );

              return (
                <div key={ev.id} className="flex gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FAF6F0] border border-[#E6DDD0]">
                    {iconEl}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-[11px] text-[#84786E]">{ev.time}</span>
                      <span className="rounded bg-[#F3ECE1] px-1.5 py-0.5 text-[10px] font-medium text-[#5C524B]">
                        {ev.metaTag}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#1A1512] mt-0.5">{ev.title}</p>
                    <p className="text-xs text-[#5C524B] mt-0.5 leading-relaxed">{ev.detail}</p>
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
