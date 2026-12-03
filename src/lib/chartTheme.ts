import type React from 'react';

export const CHART_COLORS = {
  series1: 'var(--color-chart-1)',
  series2: 'var(--color-chart-2)',
  series3: 'var(--color-chart-3)',
  series4: 'var(--color-chart-4)',
  series5: 'var(--color-chart-5)',
  grid: 'var(--color-border-subtle)',
  axisText: 'var(--color-text-secondary)',
  peakFill: 'var(--color-warning-subtle)',
  peakStroke: 'var(--color-warning-graphic)',
  danger: 'var(--color-danger-solid)',
} as const;

export const CHART_AXIS_TICK = {
  fill: 'var(--color-text-secondary)',
  fontSize: 12,
} as const;

export const CHART_AXIS_TICK_SM = {
  fill: 'var(--color-text-secondary)',
  fontSize: 11,
} as const;

export const CHART_TOOLTIP_CONTENT_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--color-bg-raised)',
  borderColor: 'var(--color-border-default)',
  borderRadius: '10px',
  fontSize: '12px',
  color: 'var(--color-text-primary)',
  boxShadow: 'var(--shadow-floating)',
};

export const CHART_TOOLTIP_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--color-text-primary)',
  fontWeight: 600,
  marginBottom: '4px',
};

export const CHART_TOOLTIP_ITEM_STYLE: React.CSSProperties = {
  color: 'var(--color-text-secondary)',
};
