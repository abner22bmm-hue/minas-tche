import React from 'react';
import { MONOGRAM_PATH_D } from '@/components/brand/MinasTcheLogo';

export function MinasTcheMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      viewBox="-133 -131 264 264"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Minas Tchê"
    >
      <rect x="-133" y="-131" width="264" height="264" rx="66" fill="#D84B37" />
      <path d={MONOGRAM_PATH_D} fill="#232323" fillRule="evenodd" />
    </svg>
  );
}
