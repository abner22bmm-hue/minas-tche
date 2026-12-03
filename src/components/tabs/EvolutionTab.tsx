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
  Compass,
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
import { BannerMedia } from '@/components/ui/BannerMedia';
import { FillTag } from '@/components/ui/FillTag';
import { useIsClient } from '@/components/ui/useIsClient';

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

  const maturityChartData = [
    { etapa: 'Antes', autonomia: 0, recuperacao: 0 },
    { etapa: 'Fase 0', autonomia: 25, recuperacao: 15 },
    { etapa: 'Fase 1', autonomia: 86, recuperacao: 78 },
    { etapa: 'Fase 2', autonomia: 90, recuperacao: 90 },
    { etapa: 'Fase 3', autonomia: 92, recuperacao: 100 },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <section className="media-banner rounded-2xl bg-[#161311] text-[#F7F5F0] p-6 lg:p-8 lg:min-h-[240px] border border-[#2F2621] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <BannerMedia image="/assets/evolution-peel-poster.webp" video="/assets/evolution-peel-loop.mp4" position="right center" />
        <div className="space-y-1.5 max-w-3xl">
          <div className="flex items-center gap-2 text-xs font-bold text-[#C26A0A]">
            <Compass className="h-4 w-4" />
            Roteiro de evolução
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
            Primeiro acabamos com a fila de 4h na sexta. Depois, blindamos o estoque.
          </h2>
          <p className="text-xs sm:text-sm text-[#C7BBAE] leading-relaxed">
            Selecione qualquer fase abaixo para visualizar entregáveis, o que muda na rotina de{' '}
            <strong className="text-white">Geison</strong>,{' '}
            <strong className="text-white">Lucas</strong> e{' '}
            <strong className="text-white">Taliene</strong>, e as metas de cada etapa.
          </p>
        </div>

        <div className="rounded-xl bg-[#161311]/55 backdrop-blur-md border border-white/10 px-4 py-3 shrink-0">
          <div className="text-[10px] text-[#A89B90]">
            Maturidade da Fase Selecionada
          </div>
          <div className="font-mono-num text-2xl font-bold text-[#4ADE80] mt-0.5">
            {selectedPhase.maturityPercent}%
          </div>
          <div className="text-[11px] text-[#C7BBAE]">{selectedPhase.numberLabel}</div>
        </div>
      </section>

      {/* Interactive Phase Selector Timeline */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {EVOLUTION_PHASES.map((phase, index) => {
          const isSelected = phase.id === selectedPhase.id;
          return (
            <button
              key={phase.id}
              type="button"
              onClick={() => setSelectedPhaseId(phase.id)}
              className={`text-left rounded-2xl p-4 border transition-all flex flex-col justify-between ${
                isSelected
                  ? 'bg-[#181512] text-white border-[#181512] shadow-lg'
                  : 'bg-white text-[#181512] border-[#E6E0D6] hover:border-[#B82914]/50 hover:bg-[#F7F5F0]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono-num text-[11px] font-bold px-2 py-0.5 rounded ${
                      isSelected
                        ? 'bg-[#B82914] text-white'
                        : 'bg-[#EFECE6] text-[#575049]'
                    }`}
                  >
                    {phase.numberLabel}
                  </span>
                  <span
                    className={`font-mono-num text-xs font-semibold ${
                      isSelected ? 'text-[#F59E0B]' : 'text-[#686058]'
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
                    isSelected ? 'text-[#C7BBAE]' : 'text-[#575049]'
                  }`}
                >
                  {phase.statusLabel}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-current/10 flex items-center justify-between text-[11px] font-semibold">
                <span>Explorar etapa {index + 1}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </button>
          );
        })}
      </section>

      {/* Selected Phase Inspector */}
      <section className="editorial-card rounded-2xl p-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#E6E0D6]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[#B82914] px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                {selectedPhase.numberLabel}
              </span>
              <span className="text-xs font-semibold text-[#8A4506]">
                {selectedPhase.statusLabel}
              </span>
            </div>
            <h3 className="font-display text-2xl font-bold text-[#181512] mt-2">
              {selectedPhase.title}
            </h3>
            <p className="text-sm text-[#575049] mt-0.5">{selectedPhase.subtitle}</p>
          </div>

          <div className="flex flex-wrap gap-3 shrink-0">
            {selectedPhase.metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] px-4 py-2.5"
              >
                <div className="text-[10px] text-[#686058]">
                  {m.label}
                </div>
                <div className="font-mono-num text-sm font-bold text-[#181512] mt-0.5">
                  {m.target}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Deliverables + Dependencies */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#575049]">
              <Layers className="h-4 w-4 text-[#B82914]" />
              Entregáveis Concretos
            </div>
            <ul className="space-y-2.5">
              {selectedPhase.deliverables.map((del) => (
                <li
                  key={del}
                  className="flex items-start gap-2.5 rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] p-3.5 text-sm text-[#181512]"
                >
                  <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{del}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#575049]">
              <ShieldCheck className="h-4 w-4 text-[#C26A0A]" />
              Dependências &amp; Alinhamentos
            </div>
            <div className="space-y-2.5">
              {selectedPhase.dependencies.map((dep) => (
                <div
                  key={dep.text}
                  className="rounded-xl bg-white border border-[#E6E0D6] p-3.5 flex items-start justify-between gap-3"
                >
                  <span className="text-xs text-[#575049] leading-relaxed">{dep.text}</span>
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
        <div className="pt-5 border-t border-[#E6E0D6] space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#575049]">
            <Users className="h-4 w-4 text-[#181512]" />
            O que muda na rotina da liderança Minas Tchê
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-[#181512]">Geison</span>
                <span className="text-[11px] font-semibold text-[#B82914]">Dono</span>
              </div>
              <p className="mt-2 text-xs text-[#575049] leading-relaxed">
                {selectedPhase.routineImpact.geison}
              </p>
            </div>

            <div className="rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-[#181512]">Lucas</span>
                <span className="text-[11px] font-semibold text-[#C26A0A]">Gestor</span>
              </div>
              <p className="mt-2 text-xs text-[#575049] leading-relaxed">
                {selectedPhase.routineImpact.lucas}
              </p>
            </div>

            <div className="rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-[#181512]">Taliene</span>
                <span className="text-[11px] font-semibold text-[#15803D]">Sócia</span>
              </div>
              <p className="mt-2 text-xs text-[#575049] leading-relaxed">
                {selectedPhase.routineImpact.taliene}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Executive Comparison Table + Interactive Monthly Impact Simulator */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Table: Antes vs Fase 1 vs Fase 2 */}
        <div className="xl:col-span-7 editorial-card rounded-2xl p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#E6E0D6]">
            <div>
              <h2 className="font-display text-lg font-bold text-[#181512]">
                Comparativo Executivo: Antes vs. Fase 1 vs. Fase 2
              </h2>
              <p className="text-xs text-[#575049] mt-0.5">
                Projeção clara de retorno operacional e financeiro para a Minas Tchê
              </p>
            </div>
            <FillTag variant="preencher" compact />
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E6E0D6] text-[11px] text-[#686058]">
                  <th className="py-2.5 pr-3 font-semibold">Indicador</th>
                  <th className="py-2.5 px-3 font-semibold">Antes</th>
                  <th className="py-2.5 px-3 font-semibold text-[#B82914]">Fase 1</th>
                  <th className="py-2.5 pl-3 font-semibold text-[#15803D]">Fase 2</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6] text-xs">
                {BEFORE_VS_PHASE_COMPARISON.map((row) => (
                  <tr key={row.metric} className="hover:bg-[#F7F5F0]/70">
                    <td className="py-3.5 pr-3 font-semibold text-[#181512]">{row.metric}</td>
                    <td className="py-3.5 px-3 text-[#686058]">{row.before}</td>
                    <td className="py-3.5 px-3 font-medium text-[#181512]">{row.phase1}</td>
                    <td className="py-3.5 pl-3 font-medium text-[#15803D]">{row.phase2}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Interactive Monthly Impact Simulator + Maturity Chart */}
        <div className="xl:col-span-5 editorial-card rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-[#B82914]" />
                <h2 className="font-display text-lg font-bold text-[#181512]">
                  Simulador de Impacto Mensal
                </h2>
              </div>
              <p className="text-xs text-[#575049] mt-0.5">
                Ajuste ticket médio e sextas no mês <FillTag variant="preencher" compact />
              </p>
            </div>
          </div>

          <div className="space-y-3 rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] p-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-[#575049]">Ticket médio simulado</span>
                <span className="font-mono-num font-bold text-[#181512]">
                  {formatBRL(avgTicketSim, 2)}
                </span>
              </div>
              <input
                type="range"
                min={70}
                max={130}
                step={5}
                value={avgTicketSim}
                onChange={(e) => setAvgTicketSim(Number(e.target.value))}
                className="w-full accent-[#B82914]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-[#575049]">Sextas-feiras de pico no mês</span>
                <span className="font-mono-num font-bold text-[#181512]">
                  {fridaysPerMonth} sextas
                </span>
              </div>
              <input
                type="range"
                min={4}
                max={5}
                step={1}
                value={fridaysPerMonth}
                onChange={(e) => setFridaysPerMonth(Number(e.target.value))}
                className="w-full accent-[#C26A0A]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E6E0D6]">
              <div>
                <div className="text-[10px] text-[#686058]">
                  Receita recuperada / mês
                </div>
                <div className="font-mono-num text-xl font-bold text-[#B82914] mt-0.5">
                  {formatBRL(projectedImpact.monthlyRecoveredRevenue)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#686058]">
                  Horas poupadas / mês
                </div>
                <div className="font-mono-num text-xl font-bold text-[#15803D] mt-0.5">
                  ~{formatNumber(projectedImpact.monthlyHoursSaved)}h
                </div>
              </div>
            </div>
          </div>

          <div className="h-[175px] w-full">
            {isClient ? (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={maturityChartData}
                  margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D6" vertical={false} />
                  <XAxis
                    dataKey="etapa"
                    tick={{ fill: '#575049', fontSize: 11 }}
                    axisLine={{ stroke: '#E6E0D6' }}
                    tickLine={false}
                  />
                  <YAxis
                    unit="%"
                    domain={[0, 100]}
                    tick={{ fill: '#575049', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      borderColor: '#E6E0D6',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="autonomia"
                    name="% Resolução IA"
                    fill="#15803D"
                    radius={[5, 5, 0, 0]}
                    barSize={18}
                  />
                  <Bar
                    dataKey="recuperacao"
                    name="Índice Impacto"
                    fill="#C26A0A"
                    radius={[5, 5, 0, 0]}
                    barSize={18}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-xl bg-[#F7F5F0] animate-pulse" />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
