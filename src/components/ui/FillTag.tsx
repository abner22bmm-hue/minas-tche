'use client';

import React from 'react';

interface FillTagProps {
  variant?: 'preencher' | 'confirmar';
  hint?: string;
  compact?: boolean;
}

/** Marcador discreto de dado simulado / a confirmar (detalhe no tooltip). */
export function FillTag({ variant = 'preencher', hint, compact = false }: FillTagProps) {
  const isConfirm = variant === 'confirmar';
  const label = isConfirm ? 'a confirmar' : 'simulado';
  const defaultHint = isConfirm
    ? 'Confirmar com Geison/Lucas se o consumo do rodízio passa pelo sistema Yunes.'
    : 'Dado simulado para demonstração. Substituir pelo valor real da Minas Tchê.';

  return (
    <span
      title={hint ?? defaultHint}
      className={`inline-flex items-center gap-1 rounded-full font-medium cursor-help ${
        compact ? 'px-1.5 py-0.5 text-[10px] leading-none' : 'px-2 py-0.5 text-[11px] leading-tight'
      } ${
        isConfirm ? 'bg-[#FEF7E6] text-[#8A4506]' : 'bg-[#EFECE6] text-[#686058]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${isConfirm ? 'bg-[#C26A0A]' : 'bg-[#A89F94]'}`}
      />
      {label}
    </span>
  );
}
