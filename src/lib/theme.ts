export type ThemePreference = 'claro' | 'escuro' | 'sistema';
export type ResolvedTheme = 'claro' | 'escuro';

export const THEME_STORAGE_KEY = 'minas-tche:theme:v1';

export function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'claro' || value === 'escuro' || value === 'sistema';
}

export function readStoredTheme(): ThemePreference {
  if (typeof window === 'undefined') return 'sistema';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : 'sistema';
  } catch {
    return 'sistema';
  }
}

export function writeStoredTheme(preference: ThemePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Modo privado ou quota indisponível — falha silenciosa segura.
  }
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === 'escuro') return 'escuro';
  if (preference === 'claro') return 'claro';
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'escuro';
  }
  return 'claro';
}

export function applyThemeToDocument(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'escuro');
    root.style.colorScheme = resolved === 'escuro' ? 'dark' : 'light';
  }
  return resolved;
}

/**
 * Script síncrono executado no <head> antes da hidratação para eliminar FOUC.
 * Usa unicamente a classe .dark em <html> + color-scheme.
 */
export const THEME_PREHYDRATION_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}';var p=window.localStorage.getItem(k);var m=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;var d=p==='escuro'||(p!=='claro'&&m);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';}catch(e){}})();`;
