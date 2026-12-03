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
    <div className="rounded-xl border border-[#E6E0D6] bg-white px-4 py-3 shadow-lg text-xs">
      <div className="flex items-center justify-between gap-3 border-b border-[#E6E0D6] pb-2 mb-2">
        <span className="font-mono-num font-bold text-[#181512]">Faixa {label}</span>
        {row.isPeakWindow && (
          <span className="rounded bg-[#FEF2F2] px-1.5 py-0.5 text-[10px] font-semibold text-[#B82914]">
            Pico Noturno
          </span>
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-5">
          <span className="text-[#575049]">Pedidos ({label})</span>
          <span className="font-mono-num font-bold text-[#B82914]">
            {formatNumber(row.pedidos)} retiradas
          </span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="text-[#575049]">Média Ter–Qui</span>
          <span className="font-mono-num font-semibold text-[#575049]">
            {formatNumber(row.pedidosMediaTerQui)} retiradas
          </span>
        </div>
        <div className="flex items-center justify-between gap-5 pt-1 border-t border-[#EFECE6]">
          <span className="text-[#686058]">Pressão de pico</span>
          <span className="font-mono-num font-semibold text-[#C26A0A]">
            +{diffPercent.toFixed(0)}%
          </span>
        </div>
      </div>
    </div>
  );
}

export function InboundTab({ scenario }: InboundTabProps) {
  const isClient = useIsClient();
  const { inbound, kpis } = scenario;

  return (
    <div className="space-y-6">
      {/* 4 Inbound KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Volume de Contatos WhatsApp</span>
            <MessageSquareText className="h-4 w-4 text-[#C26A0A]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#181512] font-mono-num">
            {formatNumber(inbound.totalContacts)}
          </div>
          <p className="mt-2 text-xs text-[#575049]">
            Base realista (~300 clientes nas sextas em Uberlândia)
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Tempo Médio e p90 de Resposta</span>
            <Clock className="h-4 w-4 text-[#15803D]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-[#15803D] font-mono-num">
              {kpis.avgResponseSeconds}s
            </span>
            <span className="font-mono-num text-xs font-semibold text-[#575049]">
              / p90 {kpis.p90ResponseSeconds}s
            </span>
          </div>
          <p className="mt-2 text-xs text-[#575049]">
            Antes: <strong className="text-[#99200E]">até 4h de espera</strong> sem IA
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Taxa de Conversão em Retirada</span>
            <Percent className="h-4 w-4 text-[#B82914]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#B82914] font-mono-num">
            {formatPercent(inbound.conversionRate)}
          </div>
          <p className="mt-2 text-xs text-[#575049]">
            <strong className="font-mono-num text-[#181512]">
              {formatNumber(kpis.pickupOrders)}
            </strong>{' '}
            pedidos enviados p/ Yunes
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Ticket Médio Retirada</span>
            <Receipt className="h-4 w-4 text-[#181512]" />
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="font-display text-3xl font-bold text-[#181512] font-mono-num">
              {formatBRL(inbound.avgTicket, 2)}
            </span>
            <FillTag variant="preencher" compact />
          </div>
          <p className="mt-2 text-xs text-[#575049]">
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
                <Flame className="h-4 w-4 text-[#B82914]" />
                <h2 className="font-display text-lg font-bold text-[#181512]">
                  Pedidos por Horário — Pico de Sexta vs. Média Ter–Qui
                </h2>
              </div>
              <p className="text-xs text-[#575049] mt-1">
                Entre 19h e 21h o volume mais que dobra — exatamente onde o WhatsApp manual travava.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs shrink-0">
              <span className="inline-flex items-center gap-1.5 text-[#575049]">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#B82914]" />
                {scenario.shortLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#575049]">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#D0C8BC]" />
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
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D6" vertical={false} />
                  <ReferenceArea
                    x1="19h"
                    x2="21h"
                    fill="#B82914"
                    fillOpacity={0.05}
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
                  <Tooltip content={<InboundComparisonTooltip />} />
                  <Bar
                    dataKey="pedidos"
                    name={scenario.shortLabel}
                    fill="#B82914"
                    radius={[6, 6, 0, 0]}
                    barSize={22}
                  />
                  <Bar
                    dataKey="pedidosMediaTerQui"
                    name="Média Ter–Qui"
                    fill="#D0C8BC"
                    radius={[6, 6, 0, 0]}
                    barSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-xl bg-[#F7F5F0] animate-pulse" />
            )}
          </div>
        </div>

        {/* Funil do Atendimento Receptivo */}
        <div className="xl:col-span-5 editorial-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#E6E0D6]">
              <div>
                <h2 className="font-display text-lg font-bold text-[#181512]">
                  Funil do Atendimento Receptivo
                </h2>
                <p className="text-xs text-[#575049] mt-0.5">
                  Do primeiro &ldquo;Oi&rdquo; no WhatsApp até o pagamento na Stone
                </p>
              </div>
              <Store className="h-4 w-4 text-[#15803D]" />
            </div>

            <div className="mt-4 space-y-4">
              {inbound.funnel.map((stage, idx) => (
                <div key={stage.step} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#181512]">{stage.step}</span>
                    <div className="flex items-baseline gap-2 shrink-0">
                      <span className="font-mono-num text-sm font-bold text-[#181512]">
                        {formatNumber(stage.count)}
                      </span>
                      <span className="font-mono-num text-[11px] font-medium text-[#686058]">
                        ({formatPercent(stage.percentage)})
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#EFECE6] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${stage.percentage}%`,
                        backgroundColor:
                          idx === 4
                            ? '#15803D'
                            : idx === 3
                              ? '#B82914'
                              : idx === 2
                                ? '#C26A0A'
                                : '#181512',
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-[#575049]">{stage.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Mix de Pedidos Simulado */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E6E0D6]">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold text-[#181512]">
                Mix Simulado de Pedidos (Retirada no Balcão)
              </h2>
              <FillTag
                variant="preencher"
                hint="Sabores, combos e preços reais do cardápio serão preenchidos com Geison e Lucas."
              />
            </div>
            <p className="text-xs text-[#575049] mt-0.5">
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
              <tr className="border-b border-[#E6E0D6] text-[11px] text-[#686058]">
                <th className="py-2.5 pr-4 font-semibold">Categoria</th>
                <th className="py-2.5 px-4 font-semibold">Exemplos Simulados</th>
                <th className="py-2.5 px-4 font-semibold text-right">Pedidos</th>
                <th className="py-2.5 px-4 font-semibold text-right">Participação</th>
                <th className="py-2.5 pl-4 font-semibold text-right">Preço Médio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE6] text-sm">
              {inbound.menuMix.map((row) => (
                <tr key={row.category} className="hover:bg-[#F7F5F0]/70 transition-colors">
                  <td className="py-3.5 pr-4 align-top">
                    <div className="font-semibold text-[#181512]">{row.category}</div>
                    {row.note && (
                      <div className="text-[11px] text-[#686058] mt-0.5">{row.note}</div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#575049] align-top max-w-md">
                    {row.exampleItems}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-[#181512] align-top">
                    {formatNumber(row.ordersCount)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num text-[#575049] align-top">
                    {formatPercent(row.sharePercent)}
                  </td>
                  <td className="py-3.5 pl-4 text-right align-top">
                    <div className="inline-flex items-center gap-1.5">
                      <span className="font-mono-num font-semibold text-[#181512]">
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
