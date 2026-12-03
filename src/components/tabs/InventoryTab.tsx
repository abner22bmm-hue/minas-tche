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
  AlertOctagon,
  CalendarClock,
  Check,
  ClipboardCheck,
  Minus,
  Package,
  Plus,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { FEFO_BATCHES, TECHNICAL_SHEET_INGREDIENTS } from '@/data/minasTcheData';
import { FefoUrgency, PurchaseSuggestion } from '@/types/dashboard';
import { formatBRL, formatNumber } from '@/lib/formatters';
import { BannerMedia } from '@/components/ui/BannerMedia';
import { FillTag } from '@/components/ui/FillTag';
import { useIsClient } from '@/components/ui/useIsClient';

interface InventoryTabProps {
  suggestions: PurchaseSuggestion[];
  onAdjustQuantity: (id: string, nextQty: number) => void;
  onDecidePurchase: (id: string, status: 'aprovado-geison' | 'aprovado-lucas' | 'recusado') => void;
  onResetPurchaseDecision: (id: string) => void;
}

export function InventoryTab({
  suggestions,
  onAdjustQuantity,
  onDecidePurchase,
  onResetPurchaseDecision,
}: InventoryTabProps) {
  const isClient = useIsClient();
  const [fefoFilter, setFefoFilter] = useState<'todos' | FefoUrgency>('todos');

  const summary = useMemo(() => {
    const pending = suggestions.filter((s) => s.status === 'pendente');
    const approved = suggestions.filter(
      (s) => s.status === 'aprovado-geison' || s.status === 'aprovado-lucas'
    );
    const refused = suggestions.filter((s) => s.status === 'recusado');
    const approvedTotal = approved.reduce(
      (acc, item) => acc + item.adjustedQty * item.unitCostEstimate,
      0
    );
    const pendingTotal = pending.reduce(
      (acc, item) => acc + item.adjustedQty * item.unitCostEstimate,
      0
    );
    return {
      pendingCount: pending.length,
      approvedCount: approved.length,
      refusedCount: refused.length,
      approvedTotal,
      pendingTotal,
    };
  }, [suggestions]);

  const filteredFefo = useMemo(() => {
    if (fefoFilter === 'todos') return FEFO_BATCHES;
    return FEFO_BATCHES.filter((b) => b.urgency === fefoFilter);
  }, [fefoFilter]);

  const stockChartData = useMemo(() => {
    return TECHNICAL_SHEET_INGREDIENTS.slice(0, 6).map((item) => ({
      name: item.ingredient.split(' ')[0] + (item.ingredient.includes('Pizza') ? ' Caixas' : ''),
      consumoSexta: item.estimatedPickupConsumption,
      estoqueAtual: item.currentStock,
    }));
  }, []);

  return (
    <div className="space-y-6">
      {/* Phase 2 Prominent Governance Banner */}
      <section className="media-banner rounded-2xl bg-[#161311] text-[#F7F5F0] p-6 lg:p-8 lg:min-h-[240px] border border-[#2F2621]">
        <BannerMedia image="/assets/phase2-ingredients-still.webp" position="right center" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-md bg-[#C26A0A] px-2.5 py-1 text-[11px] font-bold text-[#161311]">
                Fase 2 · Projeção e governança
              </span>
              <FillTag
                variant="confirmar"
                hint="Confirmar na implantação se o consumo do rodízio passa pela Yunes para somar à ficha técnica."
              />
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              O agente sugere. Quem compra é o Geison ou o Lucas.
            </h2>
            <p className="text-xs sm:text-sm text-[#C7BBAE] leading-relaxed">
              Com base no histórico das sextas (~148 retiradas) e ficha técnica teórica{' '}
              <span className="font-mono-num text-[#EFECE6]"></span>, a IA projeta
              rupturas, alerta lotes próximos ao vencimento (FEFO) e monta sugestões prontas para
              aprovação ou ajuste humano em 1 clique.
            </p>
          </div>

          {/* Real-time Approval Summary Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-3 shrink-0">
            <div className="rounded-xl bg-[#161311]/55 backdrop-blur-md border border-white/10 px-4 py-3">
              <div className="text-[10px] text-[#A89B90]">
                Pendentes
              </div>
              <div className="font-mono-num text-xl font-bold text-[#F59E0B] mt-0.5">
                {summary.pendingCount} itens
              </div>
              <div className="font-mono-num text-[11px] text-[#C7BBAE]">
                {formatBRL(summary.pendingTotal, 2)}
              </div>
            </div>

            <div className="rounded-xl bg-[#161311]/55 backdrop-blur-md border border-white/10 px-4 py-3">
              <div className="text-[10px] text-[#A89B90]">
                Aprovado (Turno)
              </div>
              <div className="font-mono-num text-xl font-bold text-[#4ADE80] mt-0.5">
                {formatBRL(summary.approvedTotal, 2)}
              </div>
              <div className="font-mono-num text-[11px] text-[#C7BBAE]">
                {summary.approvedCount} {summary.approvedCount === 1 ? 'item' : 'itens'}
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-xl bg-[#161311]/55 backdrop-blur-md border border-white/10 px-4 py-3">
              <div className="text-[10px] text-[#A89B90]">
                Autonomia de Compra
              </div>
              <div className="font-mono-num text-xl font-bold text-white mt-0.5">
                0% Auto
              </div>
              <div className="text-[11px] text-[#C7BBAE]">Só Geison / Lucas</div>
            </div>
          </div>
        </div>
      </section>

      {/* Central de Sugestões de Compra com Aprovação Interativa (Geison / Lucas) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-[#B82914]" />
              <h2 className="font-display text-lg font-bold text-[#181512]">
                Central de Sugestões de Compra (Aprovação Interativa Geison / Lucas)
              </h2>
            </div>
            <p className="text-xs text-[#575049] mt-0.5">
              Só exibimos itens realmente necessários para o próximo fim de semana. Ajuste a
              quantidade, aprove como Geison ou Lucas, ou recuse — o total atualiza na hora.
            </p>
          </div>
          <FillTag
            variant="preencher"
            hint="Fornecedores reais e preços unitários de compra serão preenchidos na Fase 2."
          />
        </div>

        <div className="grid grid-cols-1 gap-4">
          {suggestions.map((item) => {
            const lineTotal = item.adjustedQty * item.unitCostEstimate;
            const isApproved =
              item.status === 'aprovado-geison' || item.status === 'aprovado-lucas';
            const isRefused = item.status === 'recusado';

            return (
              <article
                key={item.id}
                className={`editorial-card rounded-2xl p-5 transition-all ${
                  isApproved
                    ? 'border-l-4 border-l-[#15803D]'
                    : isRefused
                      ? 'border-l-4 border-l-[#686058] opacity-80'
                      : 'border-l-4 border-l-[#C26A0A]'
                }`}
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
                  {/* Left: Item & Justification */}
                  <div className="space-y-2 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-bold text-[#181512]">
                        {item.itemName}
                      </h3>
                      {item.needsFill && <FillTag variant="preencher" compact />}
                      {item.needsConfirm && <FillTag variant="confirmar" compact />}

                      {item.status === 'pendente' && (
                        <span className="rounded-md bg-[#FFFBEB] border border-[#F59E0B]/40 px-2 py-0.5 text-[11px] font-semibold text-[#8A4506]">
                          Aguardando Geison ou Lucas
                        </span>
                      )}
                      {item.status === 'aprovado-geison' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#F0FDF4] border border-[#15803D]/30 px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">
                          <UserCheck className="h-3 w-3" />
                          Aprovado por Geison • {item.decidedAt}
                        </span>
                      )}
                      {item.status === 'aprovado-lucas' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#F0FDF4] border border-[#15803D]/30 px-2 py-0.5 text-[11px] font-semibold text-[#15803D]">
                          <UserCheck className="h-3 w-3" />
                          Aprovado por Lucas • {item.decidedAt}
                        </span>
                      )}
                      {item.status === 'recusado' && (
                        <span className="rounded-md bg-[#EFECE6] border border-[#D0C8BC] px-2 py-0.5 text-[11px] font-semibold text-[#575049]">
                          Recusado • {item.decidedAt}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#575049] leading-relaxed">{item.justification}</p>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#575049] pt-1">
                      <span>
                        Estoque atual:{' '}
                        <strong className="font-mono-num text-[#181512]">
                          {item.currentStock} {item.unit}
                        </strong>
                      </span>
                      <span>
                        Cobertura:{' '}
                        <strong className="font-mono-num text-[#B82914]">
                          {item.coverageDaysCurrent} dias
                        </strong>
                      </span>
                      <span>
                        Mínimo segurança:{' '}
                        <strong className="font-mono-num text-[#181512]">
                          {item.minSafetyStock} {item.unit}
                        </strong>
                      </span>
                      <span>
                        Fornecedor: <strong className="text-[#181512]">{item.supplierMock}</strong>
                      </span>
                    </div>
                  </div>

                  {/* Right: Inline Quantity Adjustment + Cost + Real Approval Buttons */}
                  <div className="flex flex-col sm:flex-row xl:flex-col items-stretch sm:items-center xl:items-end justify-between gap-4 shrink-0 border-t xl:border-t-0 pt-4 xl:pt-0 border-[#E6E0D6]">
                    {/* Quantity Adjuster + Estimated Cost */}
                    <div className="flex flex-wrap items-center gap-4">
                      <div>
                        <label
                          htmlFor={`qty-${item.id}`}
                          className="block text-[10px] text-[#686058] mb-1"
                        >
                          Qtd ({item.unit}) • Sugestão: {item.suggestedQty}
                        </label>
                        <div className="inline-flex items-center rounded-xl border border-[#D0C8BC] bg-[#F7F5F0]">
                          <button
                            type="button"
                            disabled={item.status !== 'pendente'}
                            onClick={() =>
                              onAdjustQuantity(item.id, Math.max(1, item.adjustedQty - 5))
                            }
                            className="p-2 text-[#575049] hover:text-[#181512] disabled:opacity-40"
                            aria-label="Diminuir quantidade"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            id={`qty-${item.id}`}
                            type="number"
                            min={1}
                            disabled={item.status !== 'pendente'}
                            value={item.adjustedQty}
                            onChange={(e) => {
                              const parsed = parseInt(e.target.value, 10);
                              if (!Number.isNaN(parsed) && parsed > 0) {
                                onAdjustQuantity(item.id, parsed);
                              }
                            }}
                            className="w-16 bg-transparent text-center font-mono-num text-sm font-bold text-[#181512] focus:outline-none disabled:opacity-70"
                          />
                          <button
                            type="button"
                            disabled={item.status !== 'pendente'}
                            onClick={() => onAdjustQuantity(item.id, item.adjustedQty + 5)}
                            className="p-2 text-[#575049] hover:text-[#181512] disabled:opacity-40"
                            aria-label="Aumentar quantidade"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="text-left sm:text-right">
                        <div className="text-[10px] text-[#686058]">
                          Custo est. ({formatBRL(item.unitCostEstimate, 2)}/{item.unit})
                        </div>
                        <div className="font-mono-num text-xl font-bold text-[#181512] mt-0.5">
                          {formatBRL(lineTotal, 2)}
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    {item.status === 'pendente' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onDecidePurchase(item.id, 'aprovado-geison')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Aprovar (Geison)
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecidePurchase(item.id, 'aprovado-lucas')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#181512] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2F2621] transition-colors"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Aprovar (Lucas)
                        </button>
                        <button
                          type="button"
                          onClick={() => onDecidePurchase(item.id, 'recusado')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D0C8BC] bg-white px-3 py-2 text-xs font-semibold text-[#575049] hover:bg-[#FEF2F2] hover:text-[#B82914] hover:border-[#B82914]/30 transition-colors"
                        >
                          <X className="h-3.5 w-3.5" />
                          Recusar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onResetPurchaseDecision(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E0D6] bg-[#F7F5F0] px-3 py-1.5 text-xs font-semibold text-[#575049] hover:text-[#181512] transition-colors"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Desfazer / Reabrir Decisão
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Split: FEFO Expiry Control + Stock vs Consumption Chart */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Controle de Vencimento (FEFO) */}
        <div className="xl:col-span-7 editorial-card rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E6E0D6]">
            <div>
              <div className="flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-[#B82914]" />
                <h2 className="font-display text-lg font-bold text-[#181512]">
                  Controle de Vencimento (FEFO)
                </h2>
              </div>
              <p className="text-xs text-[#575049] mt-0.5">
                First Expired, First Out — alertas antes de vencer para zerar descarte
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'critico', label: 'Crítico ≤3d' },
                  { id: 'atencao', label: 'Atenção ≤7d' },
                  { id: 'ok', label: 'OK' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFefoFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    fefoFilter === f.id
                      ? 'bg-[#181512] text-white'
                      : 'bg-[#F7F5F0] text-[#575049] hover:bg-[#EFECE6]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#E6E0D6] mt-2">
            {filteredFefo.map((batch) => {
              const urgencyClass =
                batch.urgency === 'critico'
                  ? 'bg-[#FEF2F2] text-[#B82914] border-[#B82914]/30'
                  : batch.urgency === 'atencao'
                    ? 'bg-[#FFFBEB] text-[#8A4506] border-[#F59E0B]/40'
                    : 'bg-[#F0FDF4] text-[#15803D] border-[#15803D]/25';

              return (
                <div key={batch.id} className="py-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-xs font-bold text-[#181512]">
                        {batch.lotCode}
                      </span>
                      <span className="text-sm font-semibold text-[#181512]">
                        {batch.ingredient}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-xs text-[#575049]">
                        {batch.quantityLabel}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${urgencyClass}`}
                      >
                        {batch.expiryDateLabel}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-[#575049] leading-relaxed">
                    <strong className="text-[#181512]">Ação recomendada:</strong>{' '}
                    {batch.recommendedAction}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Consumption vs Current Stock Chart */}
        <div className="xl:col-span-5 editorial-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#181512]">
                  Estoque Atual vs. Consumo de Sexta
                </h2>
                <p className="text-xs text-[#575049] mt-0.5">
                  Projeção baseada nas 148 pizzas de retirada <FillTag variant="preencher" compact />
                </p>
              </div>
              <Package className="h-4 w-4 text-[#C26A0A]" />
            </div>

            <div className="h-[240px] w-full">
              {isClient ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={stockChartData}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D6" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: '#575049', fontSize: 11 }}
                      axisLine={{ stroke: '#E6E0D6' }}
                      tickLine={false}
                    />
                    <YAxis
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
                      dataKey="estoqueAtual"
                      name="Estoque Atual"
                      fill="#181512"
                      radius={[5, 5, 0, 0]}
                      barSize={18}
                    />
                    <Bar
                      dataKey="consumoSexta"
                      name="Consumo Est. Sexta"
                      fill="#B82914"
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

          <div className="mt-4 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 p-3.5 flex items-start gap-2.5 text-xs text-[#78350F]">
            <ShieldAlert className="h-4 w-4 text-[#8A4506] shrink-0 mt-0.5" />
            <div>
              <strong>[CONFIRMAR] Rodízio no Salão:</strong> confirmar na implantação se as pizzas
              do rodízio são lançadas na Yunes para somar automaticamente na baixa de mussarela e
              farinha.
            </div>
          </div>
        </div>
      </section>

      {/* Consumo por Ficha Técnica */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E6E0D6]">
          <div>
            <div className="flex items-center gap-2">
              <AlertOctagon className="h-4 w-4 text-[#C26A0A]" />
              <h2 className="font-display text-lg font-bold text-[#181512]">
                Consumo Estimado por Ficha Técnica (Insumos-Chave)
              </h2>
            </div>
            <p className="text-xs text-[#575049] mt-0.5">
              Cálculo automático a partir dos pedidos de retirada + nota explícita sobre o rodízio presencial.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <FillTag variant="preencher" compact />
            <FillTag variant="confirmar" compact />
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E6E0D6] text-[11px] text-[#686058]">
                <th className="py-2.5 pr-4 font-semibold">Insumo</th>
                <th className="py-2.5 px-4 font-semibold">Ficha Técnica</th>
                <th className="py-2.5 px-4 font-semibold text-right">Consumo Retirada (Sexta)</th>
                <th className="py-2.5 px-4 font-semibold text-right">Estoque Atual</th>
                <th className="py-2.5 px-4 font-semibold text-right">Cobertura</th>
                <th className="py-2.5 pl-4 font-semibold text-right">Consumo Rodízio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE6] text-sm">
              {TECHNICAL_SHEET_INGREDIENTS.map((row) => (
                <tr key={row.id} className="hover:bg-[#F7F5F0]/70 transition-colors">
                  <td className="py-3.5 pr-4 font-semibold text-[#181512]">
                    {row.ingredient}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#575049] font-mono-num">
                    {row.usagePerPizza}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-[#181512]">
                    {formatNumber(row.estimatedPickupConsumption)} {row.unit}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-[#181512]">
                    {formatNumber(row.currentStock)} {row.unit}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <span
                      className={`inline-block rounded-md px-2 py-0.5 font-mono-num text-xs font-bold ${
                        row.coverageDays <= 1.6
                          ? 'bg-[#FEF2F2] text-[#B82914]'
                          : row.coverageDays <= 2.5
                            ? 'bg-[#FFFBEB] text-[#8A4506]'
                            : 'bg-[#F0FDF4] text-[#15803D]'
                      }`}
                    >
                      {row.coverageDays.toFixed(1).replace('.', ',')}d
                    </span>
                  </td>
                  <td className="py-3.5 pl-4 text-right">
                    <FillTag
                      variant="confirmar"
                      compact
                      hint="Confirmar se o consumo do rodízio passa pela Yunes para baixa conjunta."
                    />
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
