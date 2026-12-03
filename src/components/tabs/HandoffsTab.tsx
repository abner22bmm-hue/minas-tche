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
  AlertCircle,
  CheckCircle2,
  Clock,
  Headphones,
  MessageSquareShare,
  Sparkles,
  TrendingDown,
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
import { BannerMedia } from '@/components/ui/BannerMedia';
import { FillTag } from '@/components/ui/FillTag';
import { AccessibleChart } from '@/components/ui/AccessibleChart';
import { EmptyState } from '@/components/ui/StateFeedback';
import { useIsClient } from '@/components/ui/useIsClient';

interface HandoffsTabProps {
  scenario: ScenarioDataset;
  handoffs: HumanHandoff[];
  onResolveHandoff: (handoffId: string) => void;
  onConvertHandoffToRule: (handoffId: string) => void;
  statusFilter?: 'todos' | HandoffStatus;
  onStatusFilterChange?: (filter: 'todos' | HandoffStatus) => void;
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
      <div className="font-bold text-text-primary border-b border-border-subtle pb-1.5">
        {row.week}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-text-secondary">Taxa de repasse para humano</span>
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
  statusFilter: controlledFilter,
  onStatusFilterChange,
}: HandoffsTabProps) {
  const isClient = useIsClient();
  const [internalFilter, setInternalFilter] = useState<'todos' | HandoffStatus>('todos');
  const statusFilter = controlledFilter ?? internalFilter;
  const setStatusFilter = onStatusFilterChange ?? setInternalFilter;

  const filteredHandoffs = useMemo(() => {
    if (statusFilter === 'todos') return handoffs;
    return handoffs.filter((h) => h.status === statusFilter);
  }, [handoffs, statusFilter]);

  const openCount = handoffs.filter((h) => h.status === 'aguardando').length;
  const topReason = HANDOFF_REASON_DISTRIBUTION[0];

  const weeklyTableRows = useMemo(
    () =>
      HANDOFF_WEEKLY_SERIES.map((pt) => ({
        week: pt.week,
        handoffRate: formatPercent(pt.handoffRate),
        autonomousRate: formatPercent(pt.autonomousRate),
        milestone: pt.milestone,
      })),
    []
  );

  const reasonTableRows = useMemo(
    () =>
      HANDOFF_REASON_DISTRIBUTION.map((item) => ({
        reason: item.reason,
        share: `${item.share}%`,
        count: formatNumber(item.count),
      })),
    []
  );

  return (
    <div className="space-y-6">
      {/* 1 Destaque principal: Banner editorial de Coexistência */}
      <section className="media-banner rounded-2xl bg-bg-rail text-rail-text p-6 lg:p-8 lg:min-h-[210px] border border-rail-border flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <BannerMedia textureOnly />
        <div className="flex items-start gap-3.5 max-w-2xl">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rail-raised border border-rail-border-strong">
            <MessageSquareShare className="h-5 w-5 text-rail-success" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-rail-raised border border-rail-success/40 px-2.5 py-0.5 text-[11px] font-semibold text-rail-success">
              Coexistência oficial Meta Cloud API
            </span>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-text-on-solid">
              Repasse para humano no mesmo número de WhatsApp da Minas Tchê.
            </h2>
            <p className="text-xs sm:text-sm text-rail-text-secondary leading-relaxed">
              Quando o cliente precisa falar com o balcão, Lucas ou Taliene, a conversa não troca
              de número nem manda outro link. A equipe assume no ato com o resumo estruturado pela
              IA.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-rail-surface/85 backdrop-blur-md border border-rail-border-strong px-5 py-3.5 shrink-0">
          <div className="text-[11px] text-rail-text-muted">Evolução em 4 semanas</div>
          <div className="font-mono-num text-2xl font-bold text-rail-success mt-0.5">
            31,5% → 13,6%
          </div>
          <div className="text-[11px] text-rail-text-secondary mt-0.5">
            -17,9 p.p. com regras calibradas
          </div>
        </div>
      </section>

      {/* 4 KPIs de Repasses (DESIGN.md §3) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Taxa atual de repasse</span>
            <TrendingDown className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatPercent(scenario.handoffs.handoffRate)}
          </div>
          <p className="mt-2 text-xs text-success-text font-medium">
            {formatNumber(scenario.handoffs.totalHandoffs)} conversas no recorte {scenario.shortLabel}
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Repasses abertos agora</span>
            <Headphones className="h-4 w-4 text-accent-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-accent-text font-mono-num">
            {openCount}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            {openCount > 0 ? 'Aguardando assunção no balcão' : 'Fila limpa neste turno'}
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Tempo médio de assunção</span>
            <Clock className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-success-text font-mono-num">
            {scenario.handoffs.avgCoexistenceTakeoverSeconds}s
          </div>
          <p className="mt-2 text-xs text-text-secondary">No mesmo chat oficial do WhatsApp</p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Motivo líder de repasse</span>
            <AlertCircle className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-2xl font-bold text-text-primary truncate">
            {topReason.reason}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            <strong className="font-mono-num text-text-primary">{topReason.share}%</strong> dos
            casos ({topReason.count} atendimentos)
          </p>
        </div>
      </section>

      {/* Weekly Drop Chart + Distribution by Reason (both AccessibleChart) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7">
          <AccessibleChart
            id="handoffs-weekly-chart"
            title="Queda contínua da taxa de repasse (semana a semana)"
            conclusion="As calibrações semanais de Geison e Lucas reduziram os repasses de 31,5% para 13,6% em 4 semanas."
            headerBadge={
              <span className="rounded-lg bg-success-subtle border border-success-solid/30 px-2.5 py-1 text-xs font-semibold text-success-text">
                -17,9 p.p. em 4 semanas
              </span>
            }
            ariaDescription="Gráfico de área mostrando queda semanal da taxa de repasse para humano, de 31,5% na Semana 1 para 13,6% na Semana 4."
            heightClass="h-[260px]"
            isLoading={!isClient}
            isEmpty={HANDOFF_WEEKLY_SERIES.length === 0}
            tableColumns={[
              { key: 'week', label: 'Semana' },
              { key: 'handoffRate', label: 'Repasse humano', align: 'right' },
              { key: 'autonomousRate', label: 'Resolvido IA', align: 'right' },
              { key: 'milestone', label: 'Marco de calibração' },
            ]}
            tableRows={weeklyTableRows}
            footer={
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                    <p className="mt-1 text-[11px] text-text-secondary leading-relaxed">
                      {pt.milestone}
                    </p>
                  </div>
                ))}
              </div>
            }
          >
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
          </AccessibleChart>
        </div>

        <div className="xl:col-span-5">
          <AccessibleChart
            id="handoffs-reasons-chart"
            title="Motivos de repasse no cenário"
            conclusion={`Eventos/rodízio (${topReason.share}%) e pedidos fora do cardápio concentram 60% das transferências — ambos candidatos diretos a virar regra IA.`}
            ariaDescription={`Gráfico de barras horizontais com distribuição percentual dos ${scenario.handoffs.totalHandoffs} repasses no período ${scenario.shortLabel}.`}
            heightClass="h-[220px]"
            isLoading={!isClient}
            isEmpty={HANDOFF_REASON_DISTRIBUTION.length === 0}
            tableColumns={[
              { key: 'reason', label: 'Motivo' },
              { key: 'share', label: 'Participação', align: 'right' },
              { key: 'count', label: 'Casos', align: 'right' },
            ]}
            tableRows={reasonTableRows}
            footer={
              <div className="rounded-xl bg-bg-page border border-border-subtle p-4 text-xs text-text-secondary leading-relaxed">
                <strong className="text-text-primary">Por que isso importa para Geison e Lucas:</strong>{' '}
                cada repasse resolvido abaixo pode virar uma regra na IA na semana seguinte, reduzindo o
                esforço do balcão sem perder atendimento humanizado.
              </div>
            }
          >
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
                <Bar
                  dataKey="share"
                  fill={CHART_COLORS.series4}
                  radius={[0, 6, 6, 0]}
                  barSize={20}
                />
              </BarChart>
            </ResponsiveContainer>
          </AccessibleChart>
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

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar repasses por status">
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

        {filteredHandoffs.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              compact
              icon={<Headphones className="h-5 w-5" aria-hidden="true" />}
              title="Nenhum repasse neste filtro"
              description="A IA resolveu todos os atendimentos ativos desta categoria ou os casos já foram encerrados pela equipe."
              actionLabel="Ver todos os repasses"
              onAction={() => setStatusFilter('todos')}
            />
          </div>
        ) : (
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
                      <span className="font-mono-num text-xs font-bold text-text-primary">
                        {h.code}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusStyle}`}
                      >
                        {statusLabel}
                      </span>
                      <span className="rounded-md bg-bg-subtle border border-border-subtle px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                        {h.reason}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-text-muted">
                        <Clock className="h-3 w-3" aria-hidden="true" /> {h.timestamp} ({h.waitMinutes}{' '}
                        min)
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
        )}
      </section>
    </div>
  );
}
