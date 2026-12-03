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
  Lock,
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

interface InventoryTabProps {
  suggestions: PurchaseSuggestion[];
  onAdjustQuantity: (id: string, nextQty: number) => void;
  onDecidePurchase: (id: string, status: 'aprovado-geison' | 'aprovado-lucas' | 'recusado') => void;
  onResetPurchaseDecision: (id: string) => void;
  fefoFilter?: 'todos' | FefoUrgency;
  onFefoFilterChange?: (filter: 'todos' | FefoUrgency) => void;
}

export function InventoryTab({
  suggestions,
  onAdjustQuantity,
  onDecidePurchase,
  onResetPurchaseDecision,
  fefoFilter: controlledFilter,
  onFefoFilterChange,
}: InventoryTabProps) {
  const isClient = useIsClient();
  const [internalFilter, setInternalFilter] = useState<'todos' | FefoUrgency>('todos');
  const fefoFilter = controlledFilter ?? internalFilter;
  const setFefoFilter = onFefoFilterChange ?? setInternalFilter;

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
    const criticalFefoCount = FEFO_BATCHES.filter((b) => b.urgency === 'critico').length;
    return {
      pendingCount: pending.length,
      approvedCount: approved.length,
      refusedCount: refused.length,
      approvedTotal,
      pendingTotal,
      criticalFefoCount,
    };
  }, [suggestions]);

  const filteredFefo = useMemo(() => {
    if (fefoFilter === 'todos') return FEFO_BATCHES;
    return FEFO_BATCHES.filter((b) => b.urgency === fefoFilter);
  }, [fefoFilter]);

  const stockChartData = useMemo(() => {
    const shortLabels: Record<string, string> = {
      'ing-1': 'Mussarela',
      'ing-2': 'Farinha',
      'ing-3': 'Molho',
      'ing-4': 'Calabresa',
      'ing-5': 'Catupiry',
      'ing-6': 'Caixas',
    };
    return TECHNICAL_SHEET_INGREDIENTS.slice(0, 6).map((item) => ({
      name: shortLabels[item.id] ?? item.ingredient.split(' ')[0],
      consumoSexta: item.estimatedPickupConsumption,
      estoqueAtual: item.currentStock,
      unit: item.unit,
    }));
  }, []);

  const stockTableRows = useMemo(
    () =>
      stockChartData.map((row) => ({
        name: row.name,
        estoqueAtual: `${formatNumber(row.estoqueAtual)} ${row.unit}`,
        consumoSexta: `${formatNumber(row.consumoSexta)} ${row.unit}`,
      })),
    [stockChartData]
  );

  return (
    <div className="space-y-6">
      {/* 1 Destaque principal: Banner Fase 2 com regra inegociável */}
      <section className="media-banner rounded-2xl bg-bg-rail text-rail-text p-6 lg:p-8 lg:min-h-[220px] border border-rail-border flex flex-col justify-center">
        <BannerMedia image="/assets/phase2-ingredients-still.webp" position="right center" />
        <div className="space-y-2.5 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-md bg-warning-solid px-2.5 py-1 text-[11px] font-bold text-text-on-solid">
              Fase 2 · Projeção e governança
            </span>
            <FillTag
              variant="confirmar"
              onDark
              hint="Confirmar na implantação se o consumo do rodízio passa pela Yunes para somar à ficha técnica."
            />
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-text-on-solid">
            O agente sugere. Quem compra é o Geison ou o Lucas.
          </h2>
          <p className="text-xs sm:text-sm text-rail-text-secondary leading-relaxed">
            Com base no histórico das sextas (~148 retiradas) e na ficha técnica teórica, a IA
            projeta rupturas, alerta lotes próximos ao vencimento (FEFO) e monta sugestões prontas
            para aprovação ou ajuste humano em 1 clique.
          </p>
        </div>
      </section>

      {/* 4 KPIs de Estoque e Compras (DESIGN.md §3) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Sugestões pendentes</span>
            <ClipboardCheck className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-warning-text font-mono-num">
            {formatBRL(summary.pendingTotal, 2)}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            <strong className="font-mono-num text-text-primary">{summary.pendingCount}</strong>{' '}
            {summary.pendingCount === 1 ? 'item aguardando' : 'itens aguardando'} decisão
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Aprovado no turno</span>
            <UserCheck className="h-4 w-4 text-success-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-success-text font-mono-num">
            {formatBRL(summary.approvedTotal, 2)}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            <strong className="font-mono-num text-text-primary">{summary.approvedCount}</strong>{' '}
            {summary.approvedCount === 1 ? 'ordem aprovada' : 'ordens aprovadas'} por Geison/Lucas
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Lotes FEFO críticos (≤3d)</span>
            <CalendarClock className="h-4 w-4 text-danger-text" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-danger-text font-mono-num">
            {summary.criticalFefoCount}
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Prioridade imediata na linha de montagem
          </p>
        </div>

        <div className="editorial-card rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary">
            <span>Autonomia de compra</span>
            <Lock className="h-4 w-4 text-text-primary" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-text-primary font-mono-num">
            0% auto
          </div>
          <p className="mt-2 text-xs text-text-secondary">
            Trava absoluta: só Geison ou Lucas aprovam
          </p>
        </div>
      </section>

      {/* Central de sugestões de compra com aprovação interativa (Geison / Lucas) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-accent-text" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-text-primary">
                Central de sugestões de compra (aprovação Geison / Lucas)
              </h2>
            </div>
            <p className="text-xs text-text-secondary mt-0.5">
              Só exibimos itens realmente necessários para o próximo fim de semana. Ajuste a
              quantidade, aprove como Geison ou Lucas, ou recuse — o total atualiza na hora.
            </p>
          </div>
          <FillTag
            variant="preencher"
            hint="Fornecedores reais e preços unitários de compra serão preenchidos na Fase 2."
          />
        </div>

        {suggestions.length === 0 ? (
          <EmptyState
            title="Nenhuma sugestão de compra pendente"
            description="Todos os insumos críticos têm cobertura segura para os próximos dias."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {suggestions.map((item) => {
              const lineTotal = item.adjustedQty * item.unitCostEstimate;
              const isApproved =
                item.status === 'aprovado-geison' || item.status === 'aprovado-lucas';
              const isRefused = item.status === 'recusado';

              return (
                <article
                  key={item.id}
                  className={`editorial-card rounded-2xl p-5 transition-colors ${
                    isApproved
                      ? 'border-l-4 border-l-success-solid'
                      : isRefused
                        ? 'border-l-4 border-l-border-strong opacity-80'
                        : 'border-l-4 border-l-warning-graphic'
                  }`}
                >
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
                    {/* Left: Item & Justification */}
                    <div className="space-y-2 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-text-primary">
                          {item.itemName}
                        </h3>
                        {item.needsFill && <FillTag variant="preencher" compact />}
                        {item.needsConfirm && <FillTag variant="confirmar" compact />}

                        {item.status === 'pendente' && (
                          <span className="rounded-md bg-warning-subtle border border-warning-graphic/35 px-2 py-0.5 text-[11px] font-semibold text-warning-text">
                            Aguardando Geison ou Lucas
                          </span>
                        )}
                        {item.status === 'aprovado-geison' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-success-subtle border border-success-solid/30 px-2 py-0.5 text-[11px] font-semibold text-success-text">
                            <UserCheck className="h-3 w-3" aria-hidden="true" />
                            Aprovado por Geison • {item.decidedAt}
                          </span>
                        )}
                        {item.status === 'aprovado-lucas' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-success-subtle border border-success-solid/30 px-2 py-0.5 text-[11px] font-semibold text-success-text">
                            <UserCheck className="h-3 w-3" aria-hidden="true" />
                            Aprovado por Lucas • {item.decidedAt}
                          </span>
                        )}
                        {item.status === 'recusado' && (
                          <span className="rounded-md bg-bg-subtle border border-border-default px-2 py-0.5 text-[11px] font-semibold text-text-secondary">
                            Recusado • {item.decidedAt}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-text-secondary leading-relaxed">
                        {item.justification}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-text-secondary pt-1">
                        <span>
                          Estoque atual:{' '}
                          <strong className="font-mono-num text-text-primary">
                            {item.currentStock} {item.unit}
                          </strong>
                        </span>
                        <span>
                          Cobertura:{' '}
                          <strong className="font-mono-num text-danger-text">
                            {item.coverageDaysCurrent} dias
                          </strong>
                        </span>
                        <span>
                          Mínimo segurança:{' '}
                          <strong className="font-mono-num text-text-primary">
                            {item.minSafetyStock} {item.unit}
                          </strong>
                        </span>
                        <span>
                          Fornecedor:{' '}
                          <strong className="text-text-primary">{item.supplierMock}</strong>
                        </span>
                      </div>
                    </div>

                    {/* Right: Inline Quantity Adjustment + Cost + Real Approval Buttons */}
                    <div className="flex flex-col sm:flex-row xl:flex-col items-stretch sm:items-center xl:items-end justify-between gap-4 shrink-0 border-t xl:border-t-0 pt-4 xl:pt-0 border-border-subtle">
                      <div className="flex flex-wrap items-center gap-4">
                        <div>
                          <label
                            htmlFor={`qty-${item.id}`}
                            className="block text-[10px] text-text-muted mb-1"
                          >
                            Qtd ({item.unit}) • Sugestão: {item.suggestedQty}
                          </label>
                          <div className="inline-flex items-center rounded-xl border border-border-strong bg-bg-page">
                            <button
                              type="button"
                              disabled={item.status !== 'pendente'}
                              onClick={() =>
                                onAdjustQuantity(item.id, Math.max(1, item.adjustedQty - 5))
                              }
                              className="p-2 text-text-secondary hover:text-text-primary disabled:opacity-40"
                              aria-label={`Diminuir quantidade de ${item.itemName}`}
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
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
                              className="w-16 bg-transparent text-center font-mono-num text-sm font-bold text-text-primary rounded disabled:opacity-70"
                            />
                            <button
                              type="button"
                              disabled={item.status !== 'pendente'}
                              onClick={() => onAdjustQuantity(item.id, item.adjustedQty + 5)}
                              className="p-2 text-text-secondary hover:text-text-primary disabled:opacity-40"
                              aria-label={`Aumentar quantidade de ${item.itemName}`}
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="text-left sm:text-right">
                          <div className="text-[10px] text-text-muted">
                            Custo est. ({formatBRL(item.unitCostEstimate, 2)}/{item.unit})
                          </div>
                          <div className="font-mono-num text-xl font-bold text-text-primary mt-0.5">
                            {formatBRL(lineTotal, 2)}
                          </div>
                        </div>
                      </div>

                      {item.status === 'pendente' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onDecidePurchase(item.id, 'aprovado-geison')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-success-solid px-3.5 py-2 text-xs font-semibold text-text-on-solid hover:opacity-90 transition-opacity"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Aprovar (Geison)
                          </button>
                          <button
                            type="button"
                            onClick={() => onDecidePurchase(item.id, 'aprovado-lucas')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-text-primary px-3.5 py-2 text-xs font-semibold text-bg-page hover:opacity-90 transition-opacity"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Aprovar (Lucas)
                          </button>
                          <button
                            type="button"
                            onClick={() => onDecidePurchase(item.id, 'recusado')}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-semibold text-text-secondary hover:bg-danger-subtle hover:text-danger-text hover:border-danger-solid/40 transition-colors"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            Recusar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onResetPurchaseDecision(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-border-default bg-bg-subtle px-3 py-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Desfazer / reabrir decisão
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Split: FEFO Expiry Control + Accessible Stock vs Consumption Chart */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 editorial-card rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-subtle">
            <div>
              <div className="flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-accent-text" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-text-primary">
                  Controle de vencimento (FEFO)
                </h2>
              </div>
              <p className="text-xs text-text-secondary mt-0.5">
                First Expired, First Out — alertas antes de vencer para zerar descarte
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar lotes FEFO">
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
                  aria-pressed={fefoFilter === f.id}
                  onClick={() => setFefoFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    fefoFilter === f.id
                      ? 'bg-text-primary text-bg-page'
                      : 'bg-bg-subtle text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredFefo.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                compact
                icon={<CalendarClock className="h-5 w-5" aria-hidden="true" />}
                title="Nenhum lote neste nível de urgência"
                description="Todos os lotes da câmara fria estão fora desta faixa de vencimento."
                actionLabel="Mostrar todos os lotes"
                onAction={() => setFefoFilter('todos')}
              />
            </div>
          ) : (
            <div className="divide-y divide-border-subtle mt-2">
              {filteredFefo.map((batch) => {
                const urgencyClass =
                  batch.urgency === 'critico'
                    ? 'bg-danger-subtle text-danger-text border-danger-solid/30'
                    : batch.urgency === 'atencao'
                      ? 'bg-warning-subtle text-warning-text border-warning-graphic/35'
                      : 'bg-success-subtle text-success-text border-success-solid/30';

                return (
                  <div key={batch.id} className="py-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-xs font-bold text-text-primary">
                          {batch.lotCode}
                        </span>
                        <span className="text-sm font-semibold text-text-primary">
                          {batch.ingredient}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-xs text-text-secondary">
                          {batch.quantityLabel}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${urgencyClass}`}
                        >
                          {batch.expiryDateLabel}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-text-secondary leading-relaxed">
                      <strong className="text-text-primary">Ação recomendada:</strong>{' '}
                      {batch.recommendedAction}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Consumption vs Current Stock AccessibleChart */}
        <div className="xl:col-span-5">
          <AccessibleChart
            id="inventory-stock-chart"
            title="Estoque atual vs. consumo de sexta"
            conclusion="Mussarela, calabresa e caixas 35cm têm cobertura de apenas 1,4 a 1,5 dia — abaixo do seguro para sábado e domingo."
            icon={<Package className="h-4 w-4 text-warning-graphic" aria-hidden="true" />}
            ariaDescription="Gráfico de barras comparando estoque atual versus consumo estimado de sexta-feira para os 6 insumos-chave."
            heightClass="h-[240px]"
            isLoading={!isClient}
            isEmpty={stockChartData.length === 0}
            legend={
              <>
                <span className="inline-flex items-center gap-1.5 text-text-secondary">
                  <span className="h-2.5 w-2.5 rounded-sm bg-chart-5" />
                  Estoque atual
                </span>
                <span className="inline-flex items-center gap-1.5 text-text-secondary">
                  <span className="h-2.5 w-2.5 rounded-sm bg-chart-1" />
                  Consumo est. sexta
                </span>
              </>
            }
            tableColumns={[
              { key: 'name', label: 'Insumo' },
              { key: 'estoqueAtual', label: 'Estoque atual', align: 'right' },
              { key: 'consumoSexta', label: 'Consumo sexta', align: 'right' },
            ]}
            tableRows={stockTableRows}
            footer={
              <div className="rounded-xl bg-warning-subtle border border-warning-graphic/35 p-3.5 flex items-start gap-2.5 text-xs text-warning-text">
                <ShieldAlert className="h-4 w-4 text-warning-text shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <strong>[CONFIRMAR] Rodízio no salão:</strong> confirmar na implantação se as
                  pizzas do rodízio são lançadas na Yunes para somar automaticamente na baixa de
                  mussarela e farinha.
                </div>
              </div>
            }
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={stockChartData}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tick={CHART_AXIS_TICK_SM}
                  axisLine={{ stroke: CHART_COLORS.grid }}
                  tickLine={false}
                />
                <YAxis tick={CHART_AXIS_TICK_SM} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                  labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                  itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                />
                <Bar
                  dataKey="estoqueAtual"
                  name="Estoque atual"
                  fill={CHART_COLORS.series5}
                  radius={[5, 5, 0, 0]}
                  barSize={18}
                />
                <Bar
                  dataKey="consumoSexta"
                  name="Consumo est. sexta"
                  fill={CHART_COLORS.series1}
                  radius={[5, 5, 0, 0]}
                  barSize={18}
                />
              </BarChart>
            </ResponsiveContainer>
          </AccessibleChart>
        </div>
      </section>

      {/* Consumo por ficha técnica */}
      <section className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-subtle">
          <div>
            <div className="flex items-center gap-2">
              <AlertOctagon className="h-4 w-4 text-warning-graphic" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-text-primary">
                Consumo estimado por ficha técnica (insumos-chave)
              </h2>
            </div>
            <p className="text-xs text-text-secondary mt-0.5">
              Cálculo automático a partir dos pedidos de retirada + nota explícita sobre o rodízio
              presencial.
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
              <tr className="bg-bg-subtle border-b border-border-subtle text-xs text-text-secondary">
                <th scope="col" className="py-2.5 px-3 font-semibold rounded-tl-lg">Insumo</th>
                <th scope="col" className="py-2.5 px-4 font-semibold">Ficha técnica</th>
                <th scope="col" className="py-2.5 px-4 font-semibold text-right">
                  Consumo retirada (sexta)
                </th>
                <th scope="col" className="py-2.5 px-4 font-semibold text-right">Estoque atual</th>
                <th scope="col" className="py-2.5 px-4 font-semibold text-right">Cobertura</th>
                <th scope="col" className="py-2.5 px-3 font-semibold text-right rounded-tr-lg">
                  Consumo rodízio
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle text-sm">
              {TECHNICAL_SHEET_INGREDIENTS.map((row) => (
                <tr key={row.id} className="hover:bg-bg-subtle/60 transition-colors">
                  <td className="py-3.5 px-3 font-semibold text-text-primary">{row.ingredient}</td>
                  <td className="py-3.5 px-4 text-xs text-text-secondary font-mono-num">
                    {row.usagePerPizza}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-text-primary">
                    {formatNumber(row.estimatedPickupConsumption)} {row.unit}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-text-primary">
                    {formatNumber(row.currentStock)} {row.unit}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <span
                      className={`inline-block rounded-md px-2 py-0.5 font-mono-num text-xs font-bold ${
                        row.coverageDays <= 1.6
                          ? 'bg-danger-subtle text-danger-text'
                          : row.coverageDays <= 2.5
                            ? 'bg-warning-subtle text-warning-text'
                            : 'bg-success-subtle text-success-text'
                      }`}
                    >
                      {row.coverageDays.toFixed(1).replace('.', ',')}d
                    </span>
                  </td>
                  <td className="py-3.5 px-3 text-right">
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
