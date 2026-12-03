'use client';

import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/ThemeProvider';
import { ThemePreference } from '@/lib/theme';

const OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { value: 'claro', label: 'Claro', icon: Sun },
  { value: 'escuro', label: 'Escuro', icon: Moon },
  { value: 'sistema', label: 'Sistema', icon: Monitor },
];

export function ThemeToggle() {
  const { preference, setPreference } = useTheme();

  return (
    <div
      className="inline-flex shrink-0 items-center rounded-lg bg-bg-subtle p-1 border border-border-subtle"
      role="group"
      aria-label="Selecionar tema de aparência"
    >
      {OPTIONS.map((option) => {
        const active = preference === option.value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => setPreference(option.value)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors duration-150 ${
              active
                ? 'bg-bg-surface text-text-primary shadow-sm border border-border-subtle'
                : 'text-text-secondary hover:text-text-primary border border-transparent'
            }`}
            title={`Tema ${option.label.toLowerCase()}`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            <span className="hidden 2xl:inline">{option.label}</span>
            <span className="sr-only 2xl:hidden">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
