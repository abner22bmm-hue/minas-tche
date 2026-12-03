'use client';

import React, { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from 'react';
import {
  applyThemeToDocument,
  readStoredTheme,
  ResolvedTheme,
  resolveTheme,
  ThemePreference,
  THEME_STORAGE_KEY,
  writeStoredTheme,
} from '@/lib/theme';

interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const THEME_CHANGE_EVENT = 'minas-tche:theme-change';

function subscribeTheme(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      onStoreChange();
    }
  };
  window.addEventListener(THEME_CHANGE_EVENT, onStoreChange);
  window.addEventListener('storage', onStorage);
  media.addEventListener('change', onStoreChange);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onStoreChange);
    window.removeEventListener('storage', onStorage);
    media.removeEventListener('change', onStoreChange);
  };
}

function getClientPreferenceSnapshot(): ThemePreference {
  return readStoredTheme();
}

function getServerPreferenceSnapshot(): ThemePreference {
  return 'sistema';
}

function getClientResolvedSnapshot(): ResolvedTheme {
  return resolveTheme(readStoredTheme());
}

function getServerResolvedSnapshot(): ResolvedTheme {
  return 'claro';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const preference = useSyncExternalStore(
    subscribeTheme,
    getClientPreferenceSnapshot,
    getServerPreferenceSnapshot
  );

  const resolvedTheme = useSyncExternalStore(
    subscribeTheme,
    getClientResolvedSnapshot,
    getServerResolvedSnapshot
  );

  useEffect(() => {
    applyThemeToDocument(preference);
    if (preference !== 'sistema') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = () => {
      applyThemeToDocument('sistema');
    };
    media.addEventListener('change', handleMediaChange);
    return () => media.removeEventListener('change', handleMediaChange);
  }, [preference, resolvedTheme]);

  const setPreference = useCallback((next: ThemePreference) => {
    writeStoredTheme(next);
    applyThemeToDocument(next);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ preference, resolvedTheme, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme deve ser usado dentro de ThemeProvider');
  }
  return ctx;
}
