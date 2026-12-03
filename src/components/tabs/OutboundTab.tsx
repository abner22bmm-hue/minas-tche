'use client';

import React, { useState } from 'react';
import {
  Ban,
  CheckCheck,
  MessageCircle,
  Repeat,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { OUTBOUND_CAMPAIGNS } from '@/data/minasTcheData';
import { OutboundCampaign, ScenarioDataset } from '@/types/dashboard';
import { formatBRL, formatNumber, formatPercent } from '@/lib/formatters';
import { FillTag } from '@/components/ui/FillTag';

interface OutboundTabProps {
  scenario: ScenarioDataset;
}

export function OutboundTab({ scenario }: OutboundTabProps) {
  const [groupTab, setGroupTab] = useState<'todos' | 'recorrentes' | 'promocoes'>('todos');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(OUTBOUND_CAMPAIGNS[0].id);

  const visibleCampaigns = OUTBOUND_CAMPAIGNS.filter((c) =>
    groupTab === 'todos' ? true : c.group === groupTab
  );

  const activeCampaign: OutboundCampaign =
    OUTBOUND_CAMPAIGNS.find((c) => c.id === selectedCampaignId) ?? OUTBOUND_CAMPAIGNS[0];

  const { outbound } = scenario;

  return (
    <div className="space-y-6">
      {/* Ethics & Zero-Spam Policy Header */}
      <section className="editorial-card rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-l-4 border-l-[#15803D]">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDF4] border border-[#15803D]/25 text-[#15803D]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-[#181512]">
              Governança Outbound: 100% Base Própria • Zero Lista Comprada • Opt-out Imediato
            </h2>
            <p className="text-xs text-[#575049] mt-1 leading-relaxed">
              O agente só envia mensagens para clientes que já compraram ou frequentaram o rodízio
              da Minas Tchê, com trava de frequência e bloqueio instantâneo se o cliente responder{' '}
              <span className="font-mono-num font-semibold text-[#181512]">SAIR</span>.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded-lg bg-[#F0FDF4] border border-[#15803D]/25 px-3 py-1.5 text-xs font-semibold text-[#15803D]">
            Opt-out respeitado: {outbound.optOutRespected}%
          </span>
        </div>
      </section>

      {/* 4 Outbound KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Opt-out Respeitado</span>
            <ShieldCheck className="h-4 w-4 text-[#15803D]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#15803D] font-mono-num">
            {outbound.optOutRespected}%
          </div>
          <p className="mt-2 text-xs text-[#575049]">
            Bloqueio automático pré-envio em toda a base
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Taxa de Opt-out</span>
            <Ban className="h-4 w-4 text-[#C26A0A]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#181512] font-mono-num">
            {formatPercent(outbound.optOutRate)}
          </div>
          <p className="mt-2 text-xs text-[#15803D] font-medium">
            Meta saudável &lt; 1,8% (zero spam)
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Taxa de Resposta</span>
            <MessageCircle className="h-4 w-4 text-[#181512]" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-[#181512] font-mono-num">
            {formatPercent(outbound.replyRate)}
          </div>
          <p className="mt-2 text-xs text-[#575049]">
            Sobre{' '}
            <strong className="font-mono-num text-[#181512]">
              {formatNumber(outbound.totalSent)}
            </strong>{' '}
            contatos na base própria
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#575049]">
            <span>Retiradas &amp; Receita Gerada</span>
            <TrendingUp className="h-4 w-4 text-[#B82914]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-2xl sm:text-3xl font-bold text-[#B82914] font-mono-num">
              {formatBRL(outbound.revenueGenerated)}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#575049]">
            <span>
              <strong className="font-mono-num text-[#181512]">
                {formatNumber(outbound.recoveredOrders)}
              </strong>{' '}
              pedidos recuperados
            </span>
            <FillTag variant="preencher" compact />
          </div>
        </div>
      </section>

      {/* Divided clearly into (A) Recorrentes & (B) Promoções + Visual WhatsApp Preview */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'todos', label: 'Todas as Frentes' },
                  { id: 'recorrentes', label: '(A) Recorrentes sem pedir' },
                  { id: 'promocoes', label: '(B) Promoções Base Própria' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGroupTab(tab.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
                    groupTab === tab.id
                      ? 'bg-[#181512] text-white border-[#181512]'
                      : 'bg-white text-[#575049] border-[#E6E0D6] hover:bg-[#EFECE6]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {visibleCampaigns.map((camp) => {
              const selected = camp.id === activeCampaign.id;
              return (
                <button
                  key={camp.id}
                  type="button"
                  onClick={() => setSelectedCampaignId(camp.id)}
                  className={`w-full text-left editorial-card rounded-2xl p-5 transition-all ${
                    selected
                      ? 'ring-2 ring-[#B82914] border-[#B82914]'
                      : 'hover:border-[#D0C8BC]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        camp.group === 'recorrentes'
                          ? 'bg-[#FFFBEB] text-[#8A4506] border border-[#F59E0B]/40'
                          : 'bg-[#FEF2F2] text-[#B82914] border border-[#B82914]/25'
                      }`}
                    >
                      {camp.group === 'recorrentes' ? (
                        <Repeat className="h-3 w-3" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      {camp.group === 'recorrentes'
                        ? '(A) Recorrente fora do dia'
                        : '(B) Promoção Base Própria'}
                    </span>

                    <div className="flex items-center gap-2">
                      {camp.needsFill && <FillTag variant="preencher" compact />}
                      <span className="font-mono-num text-xs font-bold text-[#15803D]">
                        {formatBRL(camp.estimatedRevenue)}
                      </span>
                    </div>
                  </div>

                  <h3 className="font-display text-base font-bold text-[#181512] mt-2.5">
                    {camp.title}
                  </h3>
                  <p className="text-xs text-[#575049] mt-1 leading-relaxed">
                    {camp.segmentDescription}
                  </p>

                  <div className="mt-3 pt-3 border-t border-[#EFECE6] grid grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-[#686058] block text-[11px]">Base</span>
                      <span className="font-mono-num font-semibold text-[#181512]">
                        {camp.audienceCount}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#686058] block text-[11px]">Resposta</span>
                      <span className="font-mono-num font-semibold text-[#181512]">
                        {formatPercent(camp.replyRate)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#686058] block text-[11px]">Retiradas</span>
                      <span className="font-mono-num font-semibold text-[#B82914]">
                        {camp.pickupOrdersRecovered}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#686058] block text-[11px]">Opt-out</span>
                      <span className="font-mono-num font-semibold text-[#15803D]">
                        {formatPercent(camp.optOutRate)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual Real WhatsApp Preview + Rule Inspector */}
        <div className="xl:col-span-5">
          <div className="editorial-card rounded-2xl p-6 sticky top-24 space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6E0D6]">
              <div>
                <h3 className="font-display text-base font-bold text-[#181512]">
                  Prévia Real da Mensagem &amp; Regra
                </h3>
                <p className="text-xs text-[#575049]">
                  Tom cordial, direto, zero pressão • Retirada no balcão
                </p>
              </div>
              {activeCampaign.needsFill && <FillTag variant="preencher" compact />}
            </div>

            {/* WhatsApp-like authentic bubble */}
            <div className="rounded-2xl bg-[#EFEAE2] border border-[#DFD6C7] p-4 space-y-3">
              <div className="flex items-center justify-between text-[11px] text-[#575049]">
                <span className="font-semibold text-[#181512]">Minas Tchê • WhatsApp Oficial</span>
                <span className="font-mono-num">17:15</span>
              </div>
              <div className="rounded-xl rounded-tl-none bg-white px-4 py-3 shadow-sm border border-[#E6E0D6] text-xs text-[#181512] leading-relaxed">
                {activeCampaign.messagePreview}
                <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-[#686058] font-mono-num">
                  <span>17:15</span>
                  <CheckCheck className="h-3.5 w-3.5 text-[#15803D]" />
                </div>
              </div>
            </div>

            {/* Trigger & Opt-out Guardrail Inspection */}
            <div className="space-y-3 text-xs">
              <div className="rounded-xl bg-[#F7F5F0] border border-[#E6E0D6] p-3.5">
                <div className="text-[11px] font-semibold text-[#686058]">
                  Regra de Disparo Auditável
                </div>
                <p className="mt-1 text-[#181512] font-medium leading-relaxed">
                  {activeCampaign.triggerRule}
                </p>
              </div>

              <div className="rounded-xl bg-[#F0FDF4] border border-[#15803D]/25 p-3.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#166534]">
                    Guardrail de Opt-out Ativo
                  </div>
                  <div className="text-[#15803D] mt-0.5">
                    {activeCampaign.optOutRespectedPercent}% dos pedidos de saída bloqueados antes de qualquer envio
                  </div>
                </div>
                <ShieldCheck className="h-5 w-5 text-[#15803D] shrink-0" />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
