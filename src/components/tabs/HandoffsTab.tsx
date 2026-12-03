'use client';

import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Clock,
  Headphones,
  MessageSquareShare,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  HANDOFF_REASON_DISTRIBUTION,
  HANDOFF_WEEKLY_SERIES,
} from '@/data/minasTcheData';
import { HandoffStatus, HumanHandoff, ScenarioDataset } from '@/types/dashboard';
import { formatNumber, formatPercent } from '@/lib/formatters';
import {
  CHART_AXIS_TICK_SM,
  CHART_COLORS,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
} from '@/lib/chartTheme';
import { FillTag } from '@/components/ui/FillTag';
import { useIsClient } from '@/components/ui/useIsClient';

interface HandoffsTabProps {
  scenario: ScenarioDataset;
  handoffs: HumanHandoff[];
  onResolveHandoff: (handoffId: string) => void;
  onConvertHandoffToRule: (handoffId: string) => void;
}

interface WeeklyTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: {
      week: string;
      handoffRate: number;
      autonomousRate: number;
      milestone: string;
    };
  }>;
}

function WeeklyHandoffTooltip({ active, payload }: WeeklyTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="max-w-xs rounded-xl border border-border-default bg-bg-raised px-4 py-3 shadow-floating text-xs space-y-1.5">
      <div className="font-bold text-text-primary border-b border-border-subtle pb-1.5">{row.week}</div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-text-secondary">Taxa de repasse p/ humano</span>
        <span className="font-mono-num font-bold text-accent-text">
          {formatPercent(row.handoffRate)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-text-secondary">Resolvido pela IA</span>
        <span className="font-mono-num font-bold text-success-text">
          {formatPercent(row.autonomousRate)}
        </span>
      </div>
      <p className="text-[11px] text-text-secondary pt-1 border-t border-border-subtle leading-relaxed">
        {row.milestone}
      </p>
    </div>
  );
}

export function HandoffsTab({
  scenario,
  handoffs,
  onResolveHandoff,
  onConvertHandoffToRule,
}: HandoffsTabProps) {
  const isClient = useIsClient();
  const [statusFilter, setStatusFilter] = useState<'todos' | HandoffStatus>('todos');

  const filteredHandoffs = useMemo(() => {
    if (statusFilter === 'todos') return handoffs;
    return handoffs.filter((h) => h.status === statusFilter);
  }, [handoffs, statusFilter]);

  const openCount = handoffs.filter((h) => h.status === 'aguardando').length;

  return (
    <div className="space-y-6">
      {/* Coexistence Highlight Banner */}
      <section className="rounded-2xl bg-bg-rail text-rail-text px-6 py-5 border border-rail-border flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rail-raised border border-rail-border-strong">
            <MessageSquareShare className="h-5 w-5 text-rail-success" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-text-on-solid">
              Coexistência oficial Meta Cloud API • Mesmo número de WhatsApp da Minas Tchê
            </h2>
            <p className="text-xs text-rail-text-secondary mt-1 leading-relaxed">
              Quando o cliente precisa falar com o balcão ou com o Lucas/Taliene, a conversa não
              muda de número nem pede para o cliente clicar em outro link. O humano assume na hora
              com o resumo pronto pela IA.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">
          <div className="rounded-xl bg-rail-surface border border-rail-border px-4 py-2.5">
            <div className="text-[10px] text-rail-text-muted">
              Taxa atual ({scenario.shortLabel})
            </div>
            <div className="font-mono-num text-xl font-bold text-text-on-solid">
              {formatPercent(scenario.handoffs.handoffRate)}
            </div>
          </div>
          <div className="rounded-xl bg-rail-surface border border-rail-border px-4 py-2.5">
            <div className="text-[10px] text-rail-text-muted">
              Tempo de assunção
            </div>
            <div className="font-mono-num text-xl font-bold text-rail-success">
              {scenario.handoffs.avgCoexistenceTakeoverSeconds}s
            </div>
          </div>
        </div>
      </section>

      {/* Weekly Drop Chart + Distribution by Reason */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Line/Area chart showing week-by-week drop */}
        <div className="xl:col-span-7 editorial-card rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="font-display text-lg font-bold text-text-primary">
                Queda contínua da taxa de repasse (semana a semana)
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                De 31,5% na Semana 1 para 13,6% na Semana 4 com calibrações de Geison e Lucas
              </p>
            </div>
            <span className="rounded-lg bg-success-subtle border border-success-solid/30 px-2.5 py-1 text-xs font-semibold text-success-text shrink-0">
              -17,9 p.p. em 4 semanas
            </span>
          </div>

          <div className="h-[260px] w-full">
            {isClient ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart
                  data={HANDOFF_WEEKLY_SERIES}
                  margin={{ top: 10, right: 16, left: -14, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="handoffDropFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART_COLORS.series1} stopOpacity={0.25} />
                      <stop offset="95%" stopColor={CHART_COLORS.series1} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
                  <XAxis
                    dataKey="week"
                    tick={CHART_AXIS_TICK_SM}
                    axisLine={{ stroke: CHART_COLORS.grid }}
                    tickLine={false}
                  />
                  <YAxis
                    unit="%"
                    domain={[0, 40]}
                    tick={CHART_AXIS_TICK_SM}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<WeeklyHandoffTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="handoffRate"
                    stroke={CHART_COLORS.series1}
                    strokeWidth={3}
                    fill="url(#handoffDropFill)"
                    dot={{
                      r: 5,
                      fill: CHART_COLORS.series1,
                      stroke: 'var(--color-bg-surface)',
                      strokeWidth: 2,
                    }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-xl bg-bg-subtle" />
            )}
          </div>

          {/* Milestones below chart */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {HANDOFF_WEEKLY_SERIES.map((pt) => (
              <div
                key={pt.week}
                className="rounded-xl bg-bg-page border border-border-subtle p-3 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-text-primary">
                  <span>{pt.week}</span>
                  <span className="font-mono-num text-accent-text">
                    {formatPercent(pt.handoffRate)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-text-secondary leading-relaxed">{pt.milestone}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Distribution by Reason */}
        <div className="xl:col-span-5 editorial-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-text-primary">
              Motivos de repasse no cenário
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Total no período ({scenario.shortLabel}):{' '}
              <strong className="font-mono-num text-text-primary">
                {formatNumber(scenario.handoffs.totalHandoffs)}
              </strong>{' '}
              conversas transferidas
            </p>

            <div className="h-[220px] w-full mt-4">
              {isClient ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={HANDOFF_REASON_DISTRIBUTION}
                    layout="vertical"
                    margin={{ top: 0, right: 20, left: 10, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} horizontal={false} />
                    <XAxis
                      type="number"
                      unit="%"
                      tick={CHART_AXIS_TICK_SM}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="reason"
                      width={128}
                      tick={{ fill: 'var(--color-text-primary)', fontSize: 11, fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val) => [`${val}%`, 'Participação']}
                      contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                    />
                    <Bar dataKey="share" fill={CHART_COLORS.series4} radius={[0, 6, 6, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full w-full rounded-xl bg-bg-subtle" />
              )}
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-bg-page border border-border-subtle p-4 text-xs text-text-secondary leading-relaxed">
            <strong className="text-text-primary">Por que isso importa para Geison e Lucas:</strong>{' '}
            cada repasse resolvido abaixo pode virar uma regra na IA na semana seguinte, reduzindo o
            esforço do balcão sem perder atendimento humanizado.
          </div>
        </div>
      </section>

      {/* Detailed Handoffs List */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <Headphones className="h-5 w-5 text-accent-text" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-bold text-text-primary">
                Fila de repasses e resumos entregues ao humano
              </h2>
              <p className="text-xs text-text-secondary">
                {openCount} aguardando atendimento no balcão agora • Mesmo número WhatsApp
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'todos', label: 'Todos' },
                { id: 'aguardando', label: 'Aguardando' },
                { id: 'em-atendimento', label: 'Em atendimento' },
                { id: 'resolvido', label: 'Resolvidos' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={statusFilter === f.id}
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === f.id
                    ? 'bg-text-primary text-bg-page'
                    : 'bg-bg-subtle text-text-secondary hover:text-text-primary'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-border-subtle mt-2">
          {filteredHandoffs.map((h) => {
            const statusStyle =
              h.status === 'aguardando'
                ? 'bg-danger-subtle text-danger-text border-danger-solid/30'
                : h.status === 'em-atendimento'
                  ? 'bg-warning-subtle text-warning-text border-warning-graphic/35'
                  : 'bg-success-subtle text-success-text border-success-solid/30';

            const statusLabel =
              h.status === 'aguardando'
                ? 'Aguardando balcão'
                : h.status === 'em-atendimento'
                  ? `Em atendimento (${h.assignedTo})`
                  : `Resolvido (${h.assignedTo ?? 'Equipe'})`;

            return (
              <div
                key={h.id}
                className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num text-xs font-bold text-text-primary">{h.code}</span>
                    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusStyle}`}>
                      {statusLabel}
                    </span>
                    <span className="rounded-md bg-bg-subtle border border-border-subtle px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                      {h.reason}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-text-muted">
                      <Clock className="h-3 w-3" aria-hidden="true" /> {h.timestamp} ({h.waitMinutes} min)
                    </span>
                    {h.code === '#RP-108' && <FillTag variant="preencher" compact />}
                  </div>

                  <div className="text-sm font-semibold text-text-primary">
                    {h.customerName}{' '}
                    <span className="font-mono-num text-xs font-normal text-text-muted">
                      {h.customerPhoneMasked}
                    </span>
                  </div>

                  <p className="text-xs text-text-secondary leading-relaxed">
                    <strong className="text-text-primary">Resumo IA ao atendente:</strong>{' '}
                    {h.aiSummary}
                  </p>

                  {h.learnedRuleProposal && (
                    <div className="text-[11px] text-warning-text flex items-center gap-1.5 pt-0.5">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Aprendizado sugerido: <strong>{h.learnedRuleProposal}</strong>
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {h.status !== 'resolvido' ? (
                    <button
                      type="button"
                      onClick={() => onResolveHandoff(h.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-text-primary px-3.5 py-2 text-xs font-semibold text-bg-page hover:opacity-90 transition-opacity"
                    >
                      <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Assumir e resolver
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-success-text">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Concluído
                    </span>
                  )}

                  {h.learnedRuleProposal && (
                    <button
                      type="button"
                      onClick={() => onConvertHandoffToRule(h.id)}
                      disabled={h.convertedToRule}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold border transition-colors ${
                        h.convertedToRule
                          ? 'bg-success-subtle text-success-text border-success-solid/30'
                          : 'bg-bg-surface text-text-primary border-border-default hover:bg-bg-subtle'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {h.convertedToRule ? 'Regra adicionada à IA' : 'Virar regra IA'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
