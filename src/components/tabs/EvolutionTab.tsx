'use client';

import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Compass,
  Gauge,
  Layers,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  BEFORE_VS_PHASE_COMPARISON,
  EVOLUTION_PHASES,
} from '@/data/minasTcheData';
import { formatBRL, formatNumber } from '@/lib/formatters';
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
import { useIsClient } from '@/components/ui/useIsClient';

const MATURITY_CHART_DATA = [
  { etapa: 'Antes', autonomia: 0, recuperacao: 0 },
  { etapa: 'Fase 0', autonomia: 25, recuperacao: 15 },
  { etapa: 'Fase 1', autonomia: 86, recuperacao: 78 },
  { etapa: 'Fase 2', autonomia: 90, recuperacao: 90 },
  { etapa: 'Fase 3', autonomia: 92, recuperacao: 100 },
];

export function EvolutionTab() {
  const isClient = useIsClient();
  const [selectedPhaseId, setSelectedPhaseId] = useState<string>('fase-1');
  const [fridaysPerMonth, setFridaysPerMonth] = useState<number>(4);
  const [avgTicketSim, setAvgTicketSim] = useState<number>(90);

  const selectedPhase =
    EVOLUTION_PHASES.find((p) => p.id === selectedPhaseId) ?? EVOLUTION_PHASES[1];

  const projectedImpact = useMemo(() => {
    const recoveredOrdersPerFriday = 43;
    const monthlyOrdersRecovered = recoveredOrdersPerFriday * fridaysPerMonth;
    const monthlyRecoveredRevenue = monthlyOrdersRecovered * avgTicketSim;
    const monthlyHoursSaved = 95 + (fridaysPerMonth - 4) * 18;
    return {
      monthlyOrdersRecovered,
      monthlyRecoveredRevenue,
      monthlyHoursSaved,
    };
  }, [fridaysPerMonth, avgTicketSim]);

  const maturityTableRows = useMemo(
    () =>
      MATURITY_CHART_DATA.map((row) => ({
        etapa: row.etapa,
        autonomia: `${row.autonomia}%`,
        recuperacao: `${row.recuperacao}%`,
      })),
    []
  );

  return (
    <div className="space-y-6">
      {/* 1 Destaque principal: Banner de Evolução com vídeo em loop e botão de pausa */}
      <section className="media-banner rounded-2xl bg-bg-rail text-rail-text p-6 lg:p-8 lg:min-h-[220px] border border-rail-border flex flex-col justify-center">
        <BannerMedia
          image="/assets/evolution-peel-poster.webp"
          video="/assets/evolution-peel-loop.mp4"
          position="right center"
        />
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-bold text-rail-warning">
            <Compass className="h-4 w-4" aria-hidden="true" />
            Roteiro de evolução
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-text-on-solid">
            Primeiro acabamos com a fila de 4h na sexta. Depois, blindamos o estoque.
          </h2>
          <p className="text-xs sm:text-sm text-rail-text-secondary leading-relaxed">
            Selecione qualquer fase abaixo para visualizar entregáveis, o que muda na rotina de{' '}
            <strong className="text-text-on-solid">Geison</strong>,{' '}
            <strong className="text-text-on-solid">Lucas</strong> e{' '}
            <strong className="text-text-on-solid">Taliene</strong>, e as metas de cada etapa.
          </p>
        </div>
      </section>

      {/* 3 KPIs da fase / simulação (DESIGN.md §3) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Maturidade da automação</span>
            <Gauge className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-success-text font-mono-num">
            {selectedPhase.maturityPercent}%
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            {selectedPhase.numberLabel} · {selectedPhase.statusLabel}
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Pedidos e receita recuperados / mês</span>
            <TrendingUp className="h-4 w-4 text-accent-text" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-accent-text font-mono-num">
              {formatBRL(projectedImpact.monthlyRecoveredRevenue)}
            </span>
            <FillTag variant="preencher" compact />
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            ~<strong className="font-mono-num text-text-primary">{formatNumber(projectedImpact.monthlyOrdersRecovered)}</strong> retiradas/mês ({fridaysPerMonth} sextas)
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Horas economizadas / mês</span>
            <Clock className="h-4 w-4 text-text-primary" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            ~{formatNumber(projectedImpact.monthlyHoursSaved)}h
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Equipe liberada para o balcão e o salão do rodízio
          </p>
        </div>
      </section>

      {/* Interactive Phase Selector Timeline */}
      <section
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        aria-label="Linha do tempo das fases"
      >
        {EVOLUTION_PHASES.map((phase, index) => {
          const isSelected = phase.id === selectedPhase.id;
          return (
            <button
              key={phase.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedPhaseId(phase.id)}
              className={`text-left rounded-2xl p-4 border transition-colors flex flex-col justify-between ${
                isSelected
                  ? 'bg-text-primary text-bg-page border-text-primary shadow-floating'
                  : 'bg-bg-surface text-text-primary border-border-default hover:border-accent-solid/60 hover:bg-bg-subtle'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono-num text-[11px] font-bold px-2 py-0.5 rounded ${
                      isSelected
                        ? 'bg-accent-solid text-text-on-solid'
                        : 'bg-bg-subtle text-text-secondary'
                    }`}
                  >
                    {phase.numberLabel}
                  </span>
                  <span
                    className={`font-mono-num text-xs font-semibold ${
                      isSelected ? 'text-bg-page/80' : 'text-text-muted'
                    }`}
                  >
                    {phase.maturityPercent}%
                  </span>
                </div>
                <h3 className="font-display text-base font-bold mt-3 leading-snug">
                  {phase.title}
                </h3>
                <p
                  className={`text-xs mt-1 leading-relaxed ${
                    isSelected ? 'text-bg-page/80' : 'text-text-secondary'
                  }`}
                >
                  {phase.statusLabel}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-current/15 flex items-center justify-between text-[11px] font-semibold">
                <span>Explorar etapa {index + 1}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </button>
          );
        })}
      </section>

      {/* Selected Phase Inspector */}
      <section className="editorial-card rounded-2xl p-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-border-subtle">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-accent-solid px-2 py-0.5 font-mono-num text-[11px] font-bold text-text-on-solid">
                {selectedPhase.numberLabel}
              </span>
              <span className="text-xs font-semibold text-warning-text">
                {selectedPhase.statusLabel}
              </span>
            </div>
            <h3 className="font-display text-2xl font-bold text-text-primary mt-2">
              {selectedPhase.title}
            </h3>
            <p className="text-sm text-text-secondary mt-0.5">{selectedPhase.subtitle}</p>
          </div>

          <div className="flex flex-wrap gap-3 shrink-0">
            {selectedPhase.metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-xl bg-bg-page border border-border-subtle px-4 py-2.5"
              >
                <div className="text-[10px] text-text-muted">{m.label}</div>
                <div className="font-mono-num text-sm font-bold text-text-primary mt-0.5">
                  {m.target}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Deliverables + Dependencies */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-text-secondary">
              <Layers className="h-4 w-4 text-accent-text" aria-hidden="true" />
              Entregáveis concretos
            </div>
            <ul className="space-y-2.5">
              {selectedPhase.deliverables.map((del) => (
                <li
                  key={del}
                  className="flex items-start gap-2.5 rounded-xl bg-bg-page border border-border-subtle p-3.5 text-sm text-text-primary"
                >
                  <CheckCircle2 className="h-4 w-4 text-success-text shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-relaxed">{del}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-text-secondary">
              <ShieldCheck className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
              Dependências e alinhamentos
            </div>
            <div className="space-y-2.5">
              {selectedPhase.dependencies.map((dep) => (
                <div
                  key={dep.text}
                  className="rounded-xl bg-bg-surface border border-border-subtle p-3.5 flex items-start justify-between gap-3"
                >
                  <span className="text-xs text-text-secondary leading-relaxed">{dep.text}</span>
                  <FillTag
                    variant={dep.type === 'confirmar' ? 'confirmar' : 'preencher'}
                    compact
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Routine Impact: Geison, Lucas, Taliene */}
        <div className="pt-5 border-t border-border-subtle space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-text-secondary">
            <Users className="h-4 w-4 text-text-primary" aria-hidden="true" />
            O que muda na rotina da liderança Minas Tchê
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-bg-page border border-border-subtle p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-text-primary">Geison</span>
                <span className="text-[11px] font-semibold text-accent-text">Dono</span>
              </div>
              <p className="mt-2 text-xs text-text-secondary leading-relaxed">
                {selectedPhase.routineImpact.geison}
              </p>
            </div>

            <div className="rounded-xl bg-bg-page border border-border-subtle p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-text-primary">Lucas</span>
                <span className="text-[11px] font-semibold text-warning-text">Gestor</span>
              </div>
              <p className="mt-2 text-xs text-text-secondary leading-relaxed">
                {selectedPhase.routineImpact.lucas}
              </p>
            </div>

            <div className="rounded-xl bg-bg-page border border-border-subtle p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-text-primary">Taliene</span>
                <span className="text-[11px] font-semibold text-success-text">Sócia</span>
              </div>
              <p className="mt-2 text-xs text-text-secondary leading-relaxed">
                {selectedPhase.routineImpact.taliene}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Executive Comparison Table + Interactive Monthly Impact Simulator + AccessibleChart */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 editorial-card rounded-2xl p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-border-subtle">
            <div>
              <h2 className="font-display text-lg font-bold text-text-primary">
                Comparativo executivo: Antes vs. Fase 1 vs. Fase 2
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Projeção clara de retorno operacional e financeiro para a Minas Tchê
              </p>
            </div>
            <FillTag variant="preencher" compact />
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-bg-subtle border-b border-border-subtle text-xs text-text-secondary">
                  <th scope="col" className="py-2.5 px-3 font-semibold rounded-tl-lg">Indicador</th>
                  <th scope="col" className="py-2.5 px-3 font-semibold">Antes</th>
                  <th scope="col" className="py-2.5 px-3 font-semibold text-accent-text">Fase 1</th>
                  <th scope="col" className="py-2.5 px-3 font-semibold text-success-text rounded-tr-lg">
                    Fase 2
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {BEFORE_VS_PHASE_COMPARISON.map((row) => (
                  <tr key={row.metric} className="hover:bg-bg-subtle/60">
                    <td className="py-3.5 px-3 font-semibold text-text-primary">{row.metric}</td>
                    <td className="py-3.5 px-3 text-text-muted">{row.before}</td>
                    <td className="py-3.5 px-3 font-medium text-text-primary">{row.phase1}</td>
                    <td className="py-3.5 px-3 font-medium text-success-text">{row.phase2}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Simulator + Maturity AccessibleChart */}
        <div className="xl:col-span-5 space-y-6">
          <div className="editorial-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <TrendingUp className="h-4 w-4 text-accent-text" aria-hidden="true" />
                  <h2 className="font-display text-lg font-bold text-text-primary">
                    Simulador de impacto mensal
                  </h2>
                </div>
                <p className="text-xs text-text-secondary mt-0.5">
                  Ajuste ticket médio e sextas no mês <FillTag variant="preencher" compact />
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-xl bg-bg-page border border-border-subtle p-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="sim-ticket-medio" className="text-text-secondary">
                    Ticket médio simulado
                  </label>
                  <span className="font-mono-num font-bold text-text-primary">
                    {formatBRL(avgTicketSim, 2)}
                  </span>
                </div>
                <input
                  id="sim-ticket-medio"
                  type="range"
                  min={70}
                  max={130}
                  step={5}
                  value={avgTicketSim}
                  onChange={(e) => setAvgTicketSim(Number(e.target.value))}
                  className="w-full accent-accent-solid"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="sim-sextas-mes" className="text-text-secondary">
                    Sextas-feiras de pico no mês
                  </label>
                  <span className="font-mono-num font-bold text-text-primary">
                    {fridaysPerMonth} sextas
                  </span>
                </div>
                <input
                  id="sim-sextas-mes"
                  type="range"
                  min={4}
                  max={5}
                  step={1}
                  value={fridaysPerMonth}
                  onChange={(e) => setFridaysPerMonth(Number(e.target.value))}
                  className="w-full accent-warning-graphic"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border-subtle">
                <div>
                  <div className="text-[10px] text-text-muted">Receita recuperada / mês</div>
                  <div className="font-mono-num text-xl font-bold text-accent-text mt-0.5">
                    {formatBRL(projectedImpact.monthlyRecoveredRevenue)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-text-muted">Horas poupadas / mês</div>
                  <div className="font-mono-num text-xl font-bold text-success-text mt-0.5">
                    ~{formatNumber(projectedImpact.monthlyHoursSaved)}h
                  </div>
                </div>
              </div>
            </div>
          </div>

          <AccessibleChart
            id="evolution-maturity-chart"
            title="Curva de maturidade por fase"
            conclusion="A Fase 1 já entrega 86% de resolução autônoma; as Fases 2 e 3 consolidam estoque FEFO e previsão de demanda."
            ariaDescription="Gráfico de barras comparando percentual de resolução IA e índice de impacto operacional de Antes até a Fase 3."
            heightClass="h-[190px]"
            isLoading={!isClient}
            isEmpty={MATURITY_CHART_DATA.length === 0}
            legend={
              <>
                <span className="inline-flex items-center gap-1.5 text-text-secondary">
                  <span className="h-2.5 w-2.5 rounded-sm bg-chart-3" />
                  % resolução IA
                </span>
                <span className="inline-flex items-center gap-1.5 text-text-secondary">
                  <span className="h-2.5 w-2.5 rounded-sm bg-chart-4" />
                  Índice de impacto
                </span>
              </>
            }
            tableColumns={[
              { key: 'etapa', label: 'Etapa' },
              { key: 'autonomia', label: 'Resolução IA', align: 'right' },
              { key: 'recuperacao', label: 'Índice impacto', align: 'right' },
            ]}
            tableRows={maturityTableRows}
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={MATURITY_CHART_DATA}
                margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
                <XAxis
                  dataKey="etapa"
                  tick={CHART_AXIS_TICK_SM}
                  axisLine={{ stroke: CHART_COLORS.grid }}
                  tickLine={false}
                />
                <YAxis
                  unit="%"
                  domain={[0, 100]}
                  tick={CHART_AXIS_TICK_SM}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                  labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                  itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                />
                <Bar
                  dataKey="autonomia"
                  name="% Resolução IA"
                  fill={CHART_COLORS.series3}
                  radius={[5, 5, 0, 0]}
                  barSize={18}
                />
                <Bar
                  dataKey="recuperacao"
                  name="Índice impacto"
                  fill={CHART_COLORS.series4}
                  radius={[5, 5, 0, 0]}
                  barSize={18}
                />
              </BarChart>
            </ResponsiveContainer>
          </AccessibleChart>
        </div>
      </section>
    </div>
  );
}
