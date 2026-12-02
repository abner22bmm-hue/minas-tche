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
    <div className="max-w-xs rounded-xl border border-[#E6DDD0] bg-white px-4 py-3 shadow-lg text-xs space-y-1.5">
      <div className="font-bold text-[#1A1512] border-b border-[#E6DDD0] pb-1.5">{row.week}</div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#5C524B]">Taxa de Repasse p/ Humano</span>
        <span className="font-mono-num font-bold text-[#C81E1E]">
          {formatPercent(row.handoffRate)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#5C524B]">Resolvido pela IA</span>
        <span className="font-mono-num font-bold text-[#15803D]">
          {formatPercent(row.autonomousRate)}
        </span>
      </div>
      <p className="text-[11px] text-[#5C524B] pt-1 border-t border-[#F3ECE1] leading-relaxed">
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
      <section className="rounded-2xl bg-[#171311] text-[#FAF6F0] px-6 py-5 border border-[#2F2621] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2A211D] border border-[#473830]">
            <MessageSquareShare className="h-5 w-5 text-[#15803D]" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              Coexistência Oficial Meta Cloud API • Mesmo Número de WhatsApp da Minas Tchê
            </h2>
            <p className="text-xs text-[#C7BBAE] mt-1 leading-relaxed">
              Quando o cliente precisa falar com o balcão ou com o Lucas/Taliene, a conversa não
              muda de número nem pede para o cliente clicar em outro link. O humano assume na hora
              com o resumo pronto pela IA.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">
          <div className="rounded-xl bg-[#211B18] border border-[#2F2621] px-4 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[#A89B90]">
              Taxa atual ({scenario.shortLabel})
            </div>
            <div className="font-mono-num text-xl font-bold text-white">
              {formatPercent(scenario.handoffs.handoffRate)}
            </div>
          </div>
          <div className="rounded-xl bg-[#211B18] border border-[#2F2621] px-4 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[#A89B90]">
              Tempo de assunção
            </div>
            <div className="font-mono-num text-xl font-bold text-[#15803D]">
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
              <h2 className="font-display text-lg font-bold text-[#1A1512]">
                Queda Contínua da Taxa de Repasse (Semana a Semana)
              </h2>
              <p className="text-xs text-[#5C524B] mt-0.5">
                De 31,5% na Semana 1 para 13,6% na Semana 4 com calibrações de Geison e Lucas
              </p>
            </div>
            <span className="rounded-lg bg-[#F0FDF4] border border-[#15803D]/25 px-2.5 py-1 text-xs font-semibold text-[#15803D] shrink-0">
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
                      <stop offset="5%" stopColor="#C81E1E" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#C81E1E" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6DDD0" vertical={false} />
                  <XAxis
                    dataKey="week"
                    tick={{ fill: '#5C524B', fontSize: 11 }}
                    axisLine={{ stroke: '#E6DDD0' }}
                    tickLine={false}
                  />
                  <YAxis
                    unit="%"
                    domain={[0, 40]}
                    tick={{ fill: '#5C524B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<WeeklyHandoffTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="handoffRate"
                    stroke="#C81E1E"
                    strokeWidth={3}
                    fill="url(#handoffDropFill)"
                    dot={{ r: 5, fill: '#C81E1E', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-xl bg-[#FAF6F0] animate-pulse" />
            )}
          </div>

          {/* Milestones below chart */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {HANDOFF_WEEKLY_SERIES.map((pt) => (
              <div
                key={pt.week}
                className="rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] p-3 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-[#1A1512]">
                  <span>{pt.week}</span>
                  <span className="font-mono-num text-[#C81E1E]">
                    {formatPercent(pt.handoffRate)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#5C524B] leading-relaxed">{pt.milestone}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Distribution by Reason */}
        <div className="xl:col-span-5 editorial-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1A1512]">
              Motivos de Repasse no Cenário
            </h2>
            <p className="text-xs text-[#5C524B] mt-0.5">
              Total no período ({scenario.shortLabel}):{' '}
              <strong className="font-mono-num text-[#1A1512]">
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
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6DDD0" horizontal={false} />
                    <XAxis
                      type="number"
                      unit="%"
                      tick={{ fill: '#5C524B', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="reason"
                      width={128}
                      tick={{ fill: '#1A1512', fontSize: 11, fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val) => [`${val}%`, 'Participação']}
                      contentStyle={{
                        borderRadius: '12px',
                        borderColor: '#E6DDD0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="share" fill="#D97706" radius={[0, 6, 6, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full w-full rounded-xl bg-[#FAF6F0] animate-pulse" />
              )}
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] p-4 text-xs text-[#5C524B] leading-relaxed">
            <strong className="text-[#1A1512]">Por que isso importa para Geison &amp; Lucas:</strong>{' '}
            cada repasse resolvido abaixo pode virar uma regra na IA na semana seguinte, reduzindo o
            esforço do balcão sem perder atendimento humanizado.
          </div>
        </div>
      </section>

      {/* Detailed Handoffs List */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E6DDD0]">
          <div className="flex items-center gap-2.5">
            <Headphones className="h-5 w-5 text-[#C81E1E]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#1A1512]">
                Fila de Repasses &amp; Resumos Entregues ao Humano
              </h2>
              <p className="text-xs text-[#5C524B]">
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
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === f.id
                    ? 'bg-[#1A1512] text-white'
                    : 'bg-[#FAF6F0] text-[#5C524B] hover:bg-[#F3ECE1]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-[#E6DDD0] mt-2">
          {filteredHandoffs.map((h) => {
            const statusStyle =
              h.status === 'aguardando'
                ? 'bg-[#FEF2F2] text-[#C81E1E] border-[#C81E1E]/30'
                : h.status === 'em-atendimento'
                  ? 'bg-[#FFFBEB] text-[#B45309] border-[#F59E0B]/40'
                  : 'bg-[#F0FDF4] text-[#15803D] border-[#15803D]/25';

            const statusLabel =
              h.status === 'aguardando'
                ? 'Aguardando Balcão'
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
                    <span className="font-mono-num text-xs font-bold text-[#1A1512]">{h.code}</span>
                    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusStyle}`}>
                      {statusLabel}
                    </span>
                    <span className="rounded-md bg-[#F3ECE1] px-2 py-0.5 text-[11px] font-medium text-[#5C524B]">
                      {h.reason}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-[#84786E]">
                      <Clock className="h-3 w-3" /> {h.timestamp} ({h.waitMinutes} min)
                    </span>
                    {h.code === '#RP-108' && <FillTag variant="preencher" compact />}
                  </div>

                  <div className="text-sm font-semibold text-[#1A1512]">
                    {h.customerName}{' '}
                    <span className="font-mono-num text-xs font-normal text-[#84786E]">
                      {h.customerPhoneMasked}
                    </span>
                  </div>

                  <p className="text-xs text-[#5C524B] leading-relaxed">
                    <strong className="text-[#1A1512]">Resumo IA ao atendente:</strong>{' '}
                    {h.aiSummary}
                  </p>

                  {h.learnedRuleProposal && (
                    <div className="text-[11px] text-[#B45309] flex items-center gap-1.5 pt-0.5">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A1512] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2F2621] transition-colors"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Assumir &amp; Resolver
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                      <CheckCircle2 className="h-4 w-4" />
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
                          ? 'bg-[#F0FDF4] text-[#15803D] border-[#15803D]/30'
                          : 'bg-white text-[#1A1512] border-[#E6DDD0] hover:bg-[#FAF6F0]'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {h.convertedToRule ? 'Regra adicionada à IA' : 'Virar Regra IA'}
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
