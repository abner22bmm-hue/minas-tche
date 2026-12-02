'use client';

import React from 'react';

interface FillTagProps {
  variant?: 'preencher' | 'confirmar';
  hint?: string;
  compact?: boolean;
}

export function FillTag({
  variant = 'preencher',
  hint,
  compact = false,
}: FillTagProps) {
  const isConfirm = variant === 'confirmar';
  const label = isConfirm ? '[CONFIRMAR]' : '[PREENCHER]';
  const defaultHint = isConfirm
    ? 'Confirmar com Geison/Lucas se o consumo do rodízio passa pelo sistema Yunes.'
    : 'Dado simulado para demonstração — substituir pelo valor/cadastro real da Minas Tchê.';

  return (
    <span
      title={hint ?? defaultHint}
      className={`inline-flex items-center font-mono-num font-medium tracking-tight rounded border cursor-help transition-colors ${
        compact ? 'px-1.5 py-0.5 text-[10px] leading-none' : 'px-1.5 py-0.5 text-[11px] leading-tight'
      } ${
        isConfirm
          ? 'bg-[#FFFBEB] text-[#B45309] border-[#F59E0B]/40 hover:bg-[#FEF3C7]'
          : 'bg-[#F3ECE1] text-[#6B5B4D] border-[#D5C8B6] hover:bg-[#EAE0D0]'
      }`}
    >
      {label}
    </span>
  );
}
