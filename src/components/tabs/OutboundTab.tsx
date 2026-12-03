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
import { BannerMedia } from '@/components/ui/BannerMedia';
import { FillTag } from '@/components/ui/FillTag';
import { EmptyState } from '@/components/ui/StateFeedback';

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
      {/* 1 Destaque principal: Banner editorial de Reativação Ética */}
      <section className="media-banner rounded-2xl bg-bg-rail text-rail-text p-6 lg:p-8 lg:min-h-[210px] border border-rail-border flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <BannerMedia textureOnly />
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-rail-raised border border-rail-success/40 px-2.5 py-1 text-[11px] font-semibold text-rail-success">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              100% base própria · Zero lista comprada
            </span>
            <FillTag variant="preencher" onDark compact />
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-text-on-solid">
            Reativação cordial só para quem já é cliente, com opt-out imediato.
          </h2>
          <p className="text-xs sm:text-sm text-rail-text-secondary leading-relaxed">
            O agente só envia mensagens para clientes que já compraram ou frequentaram o rodízio da
            Minas Tchê, com trava de frequência e bloqueio instantâneo se o cliente responder{' '}
            <strong className="font-code text-text-on-solid">SAIR</strong>.
          </p>
        </div>

        <div className="rounded-xl bg-rail-surface/85 backdrop-blur-md border border-rail-border-strong px-5 py-3.5 shrink-0">
          <div className="text-[11px] text-rail-text-muted">Opt-out respeitado</div>
          <div className="font-mono-num text-2xl font-bold text-rail-success mt-0.5">
            {outbound.optOutRespected}%
          </div>
          <div className="text-[11px] text-rail-text-secondary mt-0.5">
            Bloqueio pré-envio em toda a base
          </div>
        </div>
      </section>

      {/* 4 KPIs de Reativação */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Opt-out respeitado</span>
            <ShieldCheck className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-success-text font-mono-num">
            {outbound.optOutRespected}%
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Bloqueio automático pré-envio em toda a base
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Taxa de opt-out</span>
            <Ban className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatPercent(outbound.optOutRate)}
          </div>
          <p className="mt-2 text-xs text-success-text font-medium">
            Meta saudável &lt; 1,8% (zero spam)
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Taxa de resposta</span>
            <MessageCircle className="h-4 w-4 text-text-primary" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            {formatPercent(outbound.replyRate)}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Sobre{' '}
            <strong className="font-mono-num text-text-primary">
              {formatNumber(outbound.totalSent)}
            </strong>{' '}
            contatos na base própria
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Retiradas e receita gerada</span>
            <TrendingUp className="h-4 w-4 text-accent-text" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-2xl sm:text-3xl font-bold text-accent-text font-mono-num">
              {formatBRL(outbound.revenueGenerated)}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
            <span>
              <strong className="font-mono-num text-text-primary">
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
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar frentes de reativação">
              {(
                [
                  { id: 'todos', label: 'Todas as frentes' },
                  { id: 'recorrentes', label: '(A) Recorrentes sem pedir' },
                  { id: 'promocoes', label: '(B) Promoções base própria' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={groupTab === tab.id}
                  onClick={() => setGroupTab(tab.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
                    groupTab === tab.id
                      ? 'bg-text-primary text-bg-page border-text-primary'
                      : 'bg-bg-surface text-text-secondary border-border-default hover:bg-bg-subtle hover:text-text-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {visibleCampaigns.length === 0 ? (
            <EmptyState
              compact
              title="Nenhuma campanha neste grupo"
              description="Altere o filtro acima para visualizar todas as frentes ativas na base própria."
              actionLabel="Ver todas as frentes"
              onAction={() => setGroupTab('todos')}
            />
          ) : (
            <div className="space-y-3">
              {visibleCampaigns.map((camp) => {
                const selected = camp.id === activeCampaign.id;
                return (
                  <button
                    key={camp.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedCampaignId(camp.id)}
                    className={`w-full text-left editorial-card rounded-2xl p-5 transition-colors ${
                      selected
                        ? 'ring-2 ring-accent-solid border-accent-solid'
                        : 'hover:border-border-strong'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          camp.group === 'recorrentes'
                            ? 'bg-warning-subtle text-warning-text border border-warning-graphic/35'
                            : 'bg-accent-subtle text-accent-text border border-accent-solid/30'
                        }`}
                      >
                        {camp.group === 'recorrentes' ? (
                          <Repeat className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                        )}
                        {camp.group === 'recorrentes'
                          ? '(A) Recorrente fora do dia'
                          : '(B) Promoção base própria'}
                      </span>

                      <div className="flex items-center gap-2">
                        {camp.needsFill && <FillTag variant="preencher" compact />}
                        <span className="font-mono-num text-xs font-bold text-success-text">
                          {formatBRL(camp.estimatedRevenue)}
                        </span>
                      </div>
                    </div>

                    <h3 className="font-display text-base font-bold text-text-primary mt-2.5">
                      {camp.title}
                    </h3>
                    <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                      {camp.segmentDescription}
                    </p>

                    <div className="mt-3 pt-3 border-t border-border-subtle grid grid-cols-4 gap-2 text-xs">
                      <div>
                        <span className="text-text-muted block text-[11px]">Base</span>
                        <span className="font-mono-num font-semibold text-text-primary">
                          {camp.audienceCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-text-muted block text-[11px]">Resposta</span>
                        <span className="font-mono-num font-semibold text-text-primary">
                          {formatPercent(camp.replyRate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-text-muted block text-[11px]">Retiradas</span>
                        <span className="font-mono-num font-semibold text-accent-text">
                          {camp.pickupOrdersRecovered}
                        </span>
                      </div>
                      <div>
                        <span className="text-text-muted block text-[11px]">Opt-out</span>
                        <span className="font-mono-num font-semibold text-success-text">
                          {formatPercent(camp.optOutRate)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Visual Real WhatsApp Preview + Rule Inspector */}
        <div className="xl:col-span-5">
          <div className="editorial-card rounded-2xl p-6 sticky top-24 space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border-subtle">
              <div>
                <h3 className="font-display text-base font-bold text-text-primary">
                  Prévia real da mensagem e regra
                </h3>
                <p className="text-xs text-text-secondary">
                  Tom cordial, direto, zero pressão • Retirada no balcão
                </p>
              </div>
              {activeCampaign.needsFill && <FillTag variant="preencher" compact />}
            </div>

            {/* WhatsApp-like authentic bubble (dark/light adaptive) */}
            <div className="rounded-2xl bg-whatsapp-canvas border border-border-default p-4 space-y-3">
              <div className="flex items-center justify-between text-[11px] text-text-secondary">
                <span className="font-semibold text-text-primary">Minas Tchê • WhatsApp oficial</span>
                <span className="font-mono-num">17:15</span>
              </div>
              <div className="rounded-xl rounded-tl-none bg-bg-surface px-4 py-3 shadow-sm border border-border-subtle text-xs text-text-primary leading-relaxed">
                {activeCampaign.messagePreview}
                <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-text-muted font-mono-num">
                  <span>17:15</span>
                  <CheckCheck className="h-3.5 w-3.5 text-success-text" aria-hidden="true" />
                </div>
              </div>
            </div>

            {/* Trigger & Opt-out Guardrail Inspection */}
            <div className="space-y-3 text-xs">
              <div className="rounded-xl bg-bg-page border border-border-subtle p-3.5">
                <div className="text-[11px] font-semibold text-text-muted">
                  Regra de disparo auditável
                </div>
                <p className="mt-1 text-text-primary font-medium leading-relaxed">
                  {activeCampaign.triggerRule}
                </p>
              </div>

              <div className="rounded-xl bg-success-subtle border border-success-solid/30 p-3.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-success-text">
                    Guardrail de opt-out ativo
                  </div>
                  <div className="text-success-text mt-0.5">
                    {activeCampaign.optOutRespectedPercent}% dos pedidos de saída bloqueados antes de
                    qualquer envio
                  </div>
                </div>
                <ShieldCheck className="h-5 w-5 text-success-text shrink-0" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
