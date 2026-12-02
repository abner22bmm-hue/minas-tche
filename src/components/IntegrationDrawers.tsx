'use client';

import React, { useEffect, useState } from 'react';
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
  const [pingResult, setPingResult] = useState<{
    latencyMs: number;
    timestamp: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!openDrawer) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [openDrawer, onClose]);

  if (!openDrawer) return null;

  const yunesStatus = yunesMockAdapter.getStatusSnapshot(lastOrderCode);

  const handlePing = async () => {
    setPinging(true);
    try {
      const res = await yunesMockAdapter.ping();
      setPingResult({
        latencyMs: res.latencyMs,
        timestamp: res.timestamp,
        message: res.message,
      });
    } finally {
      setPinging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#171311]/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative flex h-full w-full max-w-lg flex-col bg-[#FAF6F0] border-l border-[#E6DDD0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E6DDD0] bg-white px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F3ECE1] text-[#1A1512] border border-[#E6DDD0]">
              {openDrawer === 'yunes' && <Database className="h-5 w-5 text-[#D97706]" />}
              {openDrawer === 'stone' && <CreditCard className="h-5 w-5 text-[#15803D]" />}
              {openDrawer === 'checklist' && <ClipboardList className="h-5 w-5 text-[#C81E1E]" />}
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#1A1512]">
                {openDrawer === 'yunes' && 'Integração Sistema Yunes'}
                {openDrawer === 'stone' && 'Pagamento Presencial Stone'}
                {openDrawer === 'checklist' && 'Checklist de Implantação — Minas Tchê'}
              </h2>
              <p className="text-xs text-[#5C524B] mt-0.5">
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
            className="rounded-lg p-1.5 text-[#5C524B] hover:bg-[#F3ECE1] hover:text-[#1A1512] transition-colors"
            aria-label="Fechar painel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {openDrawer === 'yunes' && (
            <>
              <div className="editorial-card rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFBEB] border border-[#F59E0B]/40 px-2.5 py-1 text-xs font-semibold text-[#B45309]">
                    Adapter Mock Ativo
                  </span>
                  <FillTag variant="preencher" hint="Aguardando credenciais e endpoint oficial da Yunes." />
                </div>
                <p className="text-sm text-[#5C524B] leading-relaxed">
                  Como a API da Yunes ainda não foi confirmada, toda a comunicação com o PDV fica
                  isolada atrás de <code className="font-mono-num text-xs bg-[#F3ECE1] px-1.5 py-0.5 rounded">YunesAdapter</code>.
                  Quando recebermos as credenciais do Lucas/suporte Yunes, trocamos apenas o adapter — sem alterar o agente nem este painel.
                </p>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="rounded-lg bg-[#FAF6F0] border border-[#E6DDD0] p-3">
                    <div className="text-[11px] uppercase tracking-wider text-[#84786E]">
                      Latência simulada
                    </div>
                    <div className="font-mono-num text-lg font-bold text-[#1A1512] mt-0.5">
                      {pingResult ? `${pingResult.latencyMs} ms` : `${yunesStatus.simulatedLatencyMs} ms`}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FAF6F0] border border-[#E6DDD0] p-3">
                    <div className="text-[11px] uppercase tracking-wider text-[#84786E]">
                      Último pedido enviado
                    </div>
                    <div className="font-mono-num text-lg font-bold text-[#1A1512] mt-0.5">
                      {yunesStatus.lastOrderId}
                    </div>
                  </div>
                </div>

                <div className="pt-1 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handlePing}
                    disabled={pinging}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1A1512] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#2F2621] disabled:opacity-60 transition-colors"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${pinging ? 'animate-spin' : ''}`} />
                    {pinging ? 'Testando Adapter Mock...' : 'Testar Ping no Adapter Mock'}
                  </button>
                  {pingResult && (
                    <div className="rounded-lg bg-[#F0FDF4] border border-[#15803D]/30 px-3 py-2 text-xs text-[#166534]">
                      <span className="font-mono-num font-semibold">[{pingResult.timestamp}]</span>{' '}
                      {pingResult.message}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C524B]">
                  O que falta preencher / confirmar para produção
                </h3>
                <div className="editorial-card rounded-xl divide-y divide-[#E6DDD0]">
                  {yunesStatus.pendingFields.map((item) => (
                    <div key={item.field} className="p-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <code className="font-mono-num text-xs font-semibold text-[#1A1512]">
                          {item.field}
                        </code>
                        <FillTag
                          variant={item.tag === 'CONFIRMAR' ? 'confirmar' : 'preencher'}
                          compact
                        />
                      </div>
                      <p className="text-xs text-[#5C524B] leading-relaxed">{item.detail}</p>
                      <p className="text-[11px] text-[#84786E]">Responsável: {item.owner}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {openDrawer === 'stone' && (
            <>
              <div className="editorial-card rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F0FDF4] border border-[#15803D]/30 px-2.5 py-1 text-xs font-semibold text-[#15803D]">
                    <Store className="h-3.5 w-3.5" />
                    Maquininha Presencial • Somente Retirada
                  </span>
                </div>
                <p className="text-sm text-[#5C524B] leading-relaxed">
                  Por regra operacional inviolável da <strong>Minas Tchê</strong>,{' '}
                  <strong>não há cobrança online nem link de pagamento</strong> no WhatsApp. Todo
                  pedido é retirado no balcão e pago presencialmente na maquininha{' '}
                  <strong>Stone</strong>.
                </p>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="rounded-lg bg-[#FAF6F0] border border-[#E6DDD0] p-3">
                    <div className="text-[11px] uppercase tracking-wider text-[#84786E]">
                      Modelo Operacional
                    </div>
                    <div className="text-sm font-bold text-[#1A1512] mt-1">
                      100% Retirada Balcão
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FAF6F0] border border-[#E6DDD0] p-3">
                    <div className="text-[11px] uppercase tracking-wider text-[#84786E]">
                      Pagos na Stone (fila demo)
                    </div>
                    <div className="font-mono-num text-lg font-bold text-[#15803D] mt-0.5">
                      {stoneCollectedCount} pedidos
                    </div>
                  </div>
                </div>
              </div>

              <div className="editorial-card rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C524B]">
                  Como o fluxo funciona no balcão
                </h3>
                <ul className="space-y-2.5 text-sm text-[#5C524B]">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                    <span>
                      A IA avisa o cliente durante o atendimento que o pagamento é feito na hora da
                      retirada, na maquininha Stone.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                    <span>
                      Quando a pizza sai do forno, o cliente recebe aviso automático para ir buscar no
                      balcão.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                    <span>
                      Ao passar na Stone, o operador ou a Yunes marca como{' '}
                      <strong>Retirado &amp; Pago (Stone)</strong> na aba Pedidos.
                    </span>
                  </li>
                </ul>
                <div className="pt-2 border-t border-[#E6DDD0] flex items-center justify-between gap-2 text-xs text-[#5C524B]">
                  <span>Bandeiras aceitas e conciliação Stone (opcional)</span>
                  <FillTag variant="preencher" compact />
                </div>
              </div>
            </>
          )}

          {openDrawer === 'checklist' && (
            <>
              <div className="rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 p-4 flex items-start gap-3">
                <ShieldCheck className="h-5 w-5 text-[#B45309] shrink-0 mt-0.5" />
                <div className="text-xs text-[#78350F] leading-relaxed">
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
                      <h3 className="font-display text-sm font-bold text-[#1A1512]">
                        {group.category}
                      </h3>
                      <span className="text-[11px] font-medium text-[#84786E]">
                        {group.owner}
                      </span>
                    </div>
                    <ul className="space-y-2">
                      {group.items.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2 text-xs text-[#5C524B] leading-relaxed"
                        >
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#C81E1E] shrink-0" />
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
      </div>
    </div>
  );
}
