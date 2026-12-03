'use client';

import React, { useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/StateFeedback';

export interface ChartTableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

interface AccessibleChartProps {
  id: string;
  title: string;
  conclusion: string;
  icon?: React.ReactNode;
  headerBadge?: React.ReactNode;
  legend?: React.ReactNode;
  ariaDescription: string;
  heightClass?: string;
  isLoading?: boolean;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  errorMessage?: string | null;
  onRetry?: () => void;
  tableColumns: ChartTableColumn[];
  tableRows: Array<Record<string, string | number>>;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * Container padrão de gráficos (DESIGN.md §5.2):
 * título claro, 1 frase de conclusão, resumo acessível (role="img" + aria-labelledby/desc),
 * alternador "Ver tabela de dados" e estados carregando/vazio/erro sem salto de layout.
 */
export function AccessibleChart({
  id,
  title,
  conclusion,
  icon,
  headerBadge,
  legend,
  ariaDescription,
  heightClass = 'h-[280px]',
  isLoading = false,
  isEmpty = false,
  emptyTitle = 'Sem dados neste recorte',
  emptyDescription = 'Altere o período selecionado no topo para visualizar a série completa.',
  errorMessage = null,
  onRetry,
  tableColumns,
  tableRows,
  footer,
  className = '',
  children,
}: AccessibleChartProps) {
  const [showTable, setShowTable] = useState(false);

  return (
    <div className={`editorial-card rounded-2xl p-6 flex flex-col justify-between ${className}`}>
      <div>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {icon}
              <h2 id={`${id}-title`} className="font-display text-lg font-bold text-text-primary">
                {title}
              </h2>
            </div>
            <p className="text-xs text-text-secondary mt-1 leading-relaxed">{conclusion}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {headerBadge}
            <button
              type="button"
              aria-expanded={showTable}
              aria-controls={`${id}-table`}
              onClick={() => setShowTable((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-subtle px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-surface transition-colors"
            >
              {showTable ? (
                <>
                  <BarChart3 className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
                  Ver gráfico
                </>
              ) : (
                <>
                  <Table2 className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
                  Ver tabela de dados
                </>
              )}
            </button>
          </div>
        </div>

        {legend && !showTable && <div className="mb-3 flex flex-wrap items-center gap-4 text-xs">{legend}</div>}

        {errorMessage ? (
          <ErrorState message={errorMessage} onRetry={onRetry} />
        ) : isEmpty ? (
          <EmptyState title={emptyTitle} description={emptyDescription} compact />
        ) : showTable ? (
          <div id={`${id}-table`} className="overflow-x-auto rounded-xl border border-border-subtle">
            <table className="w-full text-left border-collapse text-xs">
              <caption className="sr-only">
                {title}. {conclusion}
              </caption>
              <thead>
                <tr className="bg-bg-subtle border-b border-border-subtle text-text-secondary">
                  {tableColumns.map((col) => (
                    <th
                      key={col.key}
                      scope="col"
                      className={`px-3.5 py-2.5 font-semibold ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle bg-bg-surface">
                {tableRows.map((row, rowIdx) => (
                  <tr key={rowIdx} className="hover:bg-bg-subtle/50">
                    {tableColumns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-3.5 py-2.5 ${
                          col.align === 'right'
                            ? 'text-right font-mono-num font-semibold text-text-primary'
                            : 'text-text-primary'
                        }`}
                      >
                        {row[col.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <figure className="m-0">
            <span id={`${id}-desc`} className="sr-only">
              {ariaDescription}
            </span>
            <div
              role="img"
              aria-labelledby={`${id}-title`}
              aria-describedby={`${id}-desc`}
              className={`${heightClass} w-full`}
            >
              {isLoading ? (
                <LoadingBlock heightClass="h-full" label={`Carregando gráfico ${title}…`} />
              ) : (
                children
              )}
            </div>
          </figure>
        )}
      </div>

      {footer && <div className="mt-4">{footer}</div>}
    </div>
  );
}
