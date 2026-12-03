'use client';

import React from 'react';
import { AlertOctagon, Inbox, RefreshCw } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}

export function EmptyState({
  title,
  description,
  icon,
  actionLabel,
  onAction,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-border-default bg-bg-page/60 ${
        compact ? 'px-4 py-6' : 'px-6 py-10'
      }`}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-subtle text-text-muted border border-border-subtle">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden="true" />}
      </div>
      <p className="mt-3 text-sm font-semibold text-text-primary">{title}</p>
      <p className="mt-1 max-w-md text-xs text-text-secondary leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-surface px-3.5 py-2 text-xs font-semibold text-text-primary hover:bg-bg-subtle transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorState({
  title = 'Não foi possível carregar este bloco',
  message,
  onRetry,
  retryLabel = 'Tentar novamente',
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-danger-solid/40 bg-danger-subtle p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-danger-text"
    >
      <div className="flex items-start gap-3">
        <AlertOctagon className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="text-xs font-bold">{title}</p>
          <p className="text-xs leading-relaxed">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-danger-solid/40 bg-bg-surface px-3 py-1.5 text-xs font-semibold text-danger-text hover:bg-danger-subtle transition-colors"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function LoadingBlock({
  heightClass = 'h-[260px]',
  label = 'Carregando dados…',
}: {
  heightClass?: string;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`${heightClass} w-full rounded-xl bg-bg-subtle border border-border-subtle flex items-end p-4 gap-3 motion-safe:animate-pulse`}
    >
      <span className="h-1/3 flex-1 rounded bg-border-subtle/70" />
      <span className="h-2/3 flex-1 rounded bg-border-subtle/70" />
      <span className="h-4/5 flex-1 rounded bg-border-subtle/70" />
      <span className="h-1/2 flex-1 rounded bg-border-subtle/70" />
      <span className="h-3/5 flex-1 rounded bg-border-subtle/70" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

/** Fallback estrutural sem salto de layout (CLS = 0) para o <Suspense> do Next.js 16.5. */
export function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Carregando painel Minas Tchê…"
      className="page-texture min-h-screen flex text-text-primary"
    >
      <aside className="hidden lg:block w-[260px] shrink-0 bg-bg-rail border-r border-rail-border p-5 space-y-4">
        <div className="h-10 rounded-lg bg-rail-surface" />
        <div className="space-y-2 pt-4">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="h-10 rounded-lg bg-rail-surface/80" />
          ))}
        </div>
      </aside>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="h-16 border-b border-border-subtle bg-bg-page px-6 flex items-center justify-between">
          <div className="h-6 w-48 rounded bg-bg-subtle" />
          <div className="h-9 w-72 rounded-lg bg-bg-subtle" />
        </div>
        <div className="flex-1 px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1360px] w-full mx-auto space-y-6">
          <div className="h-[300px] rounded-2xl bg-bg-rail/90" />
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-[132px] rounded-xl bg-bg-surface border border-border-subtle" />
            ))}
          </div>
          <div className="h-[360px] rounded-2xl bg-bg-surface border border-border-subtle" />
        </div>
      </div>
    </div>
  );
}
