'use client';

import React from 'react';

interface FillTagProps {
  variant?: 'preencher' | 'confirmar';
  hint?: string;
  compact?: boolean;
  /** Usa contraste alto sobre superfícies escuras fixas (banners e sidebar). */
  onDark?: boolean;
}

/** Marcador discreto de dado simulado / a confirmar (detalhe no tooltip). */
export function FillTag({
  variant = 'preencher',
  hint,
  compact = false,
  onDark = false,
}: FillTagProps) {
  const isConfirm = variant === 'confirmar';
  const label = isConfirm ? 'a confirmar' : 'simulado';
  const defaultHint = isConfirm
    ? 'Confirmar com Geison/Lucas se o consumo do rodízio passa pelo sistema Yunes.'
    : 'Dado simulado para demonstração. Substituir pelo valor real da Minas Tchê.';

  const colorClasses = onDark
    ? isConfirm
      ? 'bg-rail-raised text-rail-warning border border-rail-warning/40'
      : 'bg-rail-raised text-rail-text-secondary border border-rail-border-strong'
    : isConfirm
      ? 'bg-warning-subtle text-warning-text border border-warning-graphic/25'
      : 'bg-bg-subtle text-text-muted border border-border-subtle';

  const dotClasses = onDark
    ? isConfirm
      ? 'bg-rail-warning'
      : 'bg-rail-text-muted'
    : isConfirm
      ? 'bg-warning-graphic'
      : 'bg-border-strong';

  return (
    <span
      title={hint ?? defaultHint}
      className={`inline-flex items-center gap-1 rounded-full font-medium cursor-help ${
        compact ? 'px-1.5 py-0.5 text-[10px] leading-none' : 'px-2 py-0.5 text-[11px] leading-tight'
      } ${colorClasses}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClasses}`} />
      {label}
    </span>
  );
}
