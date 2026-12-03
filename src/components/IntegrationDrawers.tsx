'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Database,
  RefreshCw,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { yunesMockAdapter } from '@/lib/adapters/yunes';
import { PENDING_CHECKLIST_ITEMS } from '@/data/minasTcheData';
import { FillTag } from '@/components/ui/FillTag';
import { FocusTrapDrawer } from '@/components/ui/FocusTrapDrawer';
import { BannerMedia } from '@/components/ui/BannerMedia';
import { ErrorState } from '@/components/ui/StateFeedback';

export type DrawerType = 'yunes' | 'stone' | 'checklist' | null;

interface IntegrationDrawersProps {
  openDrawer: DrawerType;
  onClose: () => void;
  lastOrderCode: string;
  stoneCollectedCount: number;
}

export function IntegrationDrawers({
  openDrawer,
  onClose,
  lastOrderCode,
  stoneCollectedCount,
}: IntegrationDrawersProps) {
  const [pinging, setPinging] = useState(false);
  const [pingError, setPingError] = useState<string | null>(null);
  const [pingResult, setPingResult] = useState<{
    latencyMs: number;
    timestamp: string;
    message: string;
  } | null>(null);

  const yunesStatus = yunesMockAdapter.getStatusSnapshot(lastOrderCode);

  const handlePing = async () => {
    setPinging(true);
    setPingError(null);
    try {
      const res = await yunesMockAdapter.ping();
      setPingResult({
        latencyMs: res.latencyMs,
        timestamp: res.timestamp,
        message: res.message,
      });
    } catch {
      setPingError(
        `Sem resposta do adapter Yunes. O pedido ${lastOrderCode} foi mantido na fila local — tente reenviar ou confirme manualmente no balcão.`
      );
    } finally {
      setPinging(false);
    }
  };

  return (
    <FocusTrapDrawer
      open={Boolean(openDrawer)}
      onClose={onClose}
      labelledBy="integration-drawer-title"
      side="right"
      panelClassName="w-full max-w-lg bg-bg-page border-l border-border-default shadow-drawer"
    >
      {/* Drawer Header */}
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle bg-bg-surface px-6 py-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bg-subtle text-text-primary border border-border-subtle">
            {openDrawer === 'yunes' && <Database className="h-5 w-5 text-warning-graphic" aria-hidden="true" />}
            {openDrawer === 'stone' && <CreditCard className="h-5 w-5 text-success-text" aria-hidden="true" />}
            {openDrawer === 'checklist' && <ClipboardList className="h-5 w-5 text-accent-text" aria-hidden="true" />}
          </div>
          <div>
            <h2 id="integration-drawer-title" className="font-display text-lg font-bold text-text-primary">
              {openDrawer === 'yunes' && 'Integração sistema Yunes'}
              {openDrawer === 'stone' && 'Pagamento presencial Stone'}
              {openDrawer === 'checklist' && 'Checklist de implantação — Minas Tchê'}
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              {openDrawer === 'yunes' && 'Adapter mockado desacoplado • Pronto para API oficial'}
              {openDrawer === 'stone' && 'Maquininha física no balcão • Somente retirada'}
              {openDrawer === 'checklist' &&
                'Itens reais pendentes com Geison, Lucas e Taliene antes do go-live'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-2 text-text-secondary hover:bg-bg-subtle hover:text-text-primary transition-colors"
          aria-label="Fechar painel lateral"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Drawer Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-5 space-y-5">
        {openDrawer === 'yunes' && (
          <>
            <div className="editorial-card rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-subtle border border-warning-graphic/35 px-2.5 py-1 text-xs font-semibold text-warning-text">
                  Adapter mock ativo
                </span>
                <FillTag variant="preencher" hint="Aguardando credenciais e endpoint oficial da Yunes." />
              </div>
              <p className="text-sm text-text-secondary leading-relaxed">
                Como a API da Yunes ainda não foi confirmada, toda a comunicação com o PDV fica
                isolada atrás de{' '}
                <code className="font-code text-xs bg-bg-subtle text-text-primary px-1.5 py-0.5 rounded">
                  YunesAdapter
                </code>
                . Quando recebermos as credenciais do Lucas/suporte Yunes, trocamos apenas o adapter — sem alterar o agente nem este painel.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="rounded-lg bg-bg-page border border-border-subtle p-3">
                  <div className="text-[11px] text-text-muted">Latência simulada</div>
                  <div className="font-mono-num text-lg font-bold text-text-primary mt-0.5">
                    {pingResult ? `${pingResult.latencyMs} ms` : `${yunesStatus.simulatedLatencyMs} ms`}
                  </div>
                </div>
                <div className="rounded-lg bg-bg-page border border-border-subtle p-3">
                  <div className="text-[11px] text-text-muted">Último pedido enviado</div>
                  <div className="font-mono-num text-lg font-bold text-text-primary mt-0.5">
                    {yunesStatus.lastOrderId}
                  </div>
                </div>
              </div>

              <div className="pt-1 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handlePing}
                  disabled={pinging}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-text-primary px-4 py-2.5 text-xs font-semibold text-bg-page hover:opacity-90 disabled:opacity-60 transition-opacity"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${pinging ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
                  {pinging ? 'Testando adapter mock…' : 'Testar ping no adapter mock'}
                </button>
                <div role="status" aria-live="polite">
                  {pingResult && (
                    <div className="rounded-lg bg-success-subtle border border-success-solid/30 px-3 py-2 text-xs text-success-text">
                      <span className="font-mono-num font-semibold">[{pingResult.timestamp}]</span>{' '}
                      {pingResult.message}
                    </div>
                  )}
                </div>
                {pingError && <ErrorState message={pingError} onRetry={handlePing} />}
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-text-secondary">
                O que falta preencher / confirmar para produção
              </h3>
              <div className="editorial-card rounded-xl divide-y divide-border-subtle">
                {yunesStatus.pendingFields.map((item) => (
                  <div key={item.field} className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-code text-xs font-semibold text-text-primary">
                        {item.field}
                      </code>
                      <FillTag
                        variant={item.tag === 'CONFIRMAR' ? 'confirmar' : 'preencher'}
                        compact
                      />
                    </div>
                    <p className="text-xs text-text-secondary leading-relaxed">{item.detail}</p>
                    <p className="text-[11px] text-text-muted">Responsável: {item.owner}</p>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {openDrawer === 'stone' && (
          <>
            <div className="media-banner rounded-xl p-4 text-rail-text min-h-[120px] flex flex-col justify-end">
              <BannerMedia image="/assets/counter-pickup-editorial.webp" position="75% 60%" />
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-rail-surface/90 border border-rail-success/40 px-2.5 py-1 text-[11px] font-semibold text-rail-success">
                <Store className="h-3.5 w-3.5" aria-hidden="true" />
                Maquininha presencial • Somente retirada
              </span>
              <p className="mt-2 text-xs text-rail-text-secondary max-w-xs">
                0% cobrança online no WhatsApp. Pagamento na Stone ao retirar no balcão.
              </p>
            </div>

            <div className="editorial-card rounded-xl p-4 space-y-3">
              <p className="text-sm text-text-secondary leading-relaxed">
                Por regra operacional inviolável da <strong className="text-text-primary">Minas Tchê</strong>,{' '}
                <strong className="text-text-primary">não há cobrança online nem link de pagamento</strong> no WhatsApp. Todo
                pedido é retirado no balcão e pago presencialmente na maquininha{' '}
                <strong className="text-text-primary">Stone</strong>.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="rounded-lg bg-bg-page border border-border-subtle p-3">
                  <div className="text-[11px] text-text-muted">Modelo operacional</div>
                  <div className="text-sm font-bold text-text-primary mt-1">
                    100% retirada no balcão
                  </div>
                </div>
                <div className="rounded-lg bg-bg-page border border-border-subtle p-3">
                  <div className="text-[11px] text-text-muted">Pagos na Stone (fila demo)</div>
                  <div className="font-mono-num text-lg font-bold text-success-text mt-0.5">
                    {stoneCollectedCount} pedidos
                  </div>
                </div>
              </div>
            </div>

            <div className="editorial-card rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-semibold text-text-secondary">
                Como o fluxo funciona no balcão
              </h3>
              <ul className="space-y-2.5 text-sm text-text-secondary">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-success-text shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    A IA avisa o cliente durante o atendimento que o pagamento é feito na hora da
                    retirada, na maquininha Stone.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-success-text shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Quando a pizza sai do forno, o cliente recebe aviso automático para ir buscar no
                    balcão.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-success-text shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Ao passar na Stone, o operador ou a Yunes marca como{' '}
                    <strong className="text-text-primary">Retirado e pago (Stone)</strong> na aba Pedidos.
                  </span>
                </li>
              </ul>
              <div className="pt-2 border-t border-border-subtle flex items-center justify-between gap-2 text-xs text-text-secondary">
                <span>Bandeiras aceitas e conciliação Stone (opcional)</span>
                <FillTag variant="preencher" compact />
              </div>
            </div>
          </>
        )}

        {openDrawer === 'checklist' && (
          <>
            <div className="rounded-xl bg-warning-subtle border border-warning-graphic/35 p-4 flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-warning-text shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-warning-text leading-relaxed">
                <strong>Transparência ROV Soluções Inteligentes:</strong> os valores de cardápio,
                fornecedores, gramaturas e credenciais abaixo estão marcados com{' '}
                <FillTag variant="preencher" compact /> ou <FillTag variant="confirmar" compact />{' '}
                nesta demo para serem substituídos pelos dados reais da Minas Tchê.
              </div>
            </div>

            <div className="space-y-4">
              {PENDING_CHECKLIST_ITEMS.map((group) => (
                <div key={group.category} className="editorial-card rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-text-primary">
                      {group.category}
                    </h3>
                    <span className="text-[11px] font-medium text-text-muted">{group.owner}</span>
                  </div>
                  <ul className="space-y-2">
                    {group.items.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2 text-xs text-text-secondary leading-relaxed"
                      >
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-accent-solid shrink-0" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </FocusTrapDrawer>
  );
}
