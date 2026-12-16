export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export function parseThemeMode(value: string | null): ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === 'system') return systemPrefersDark ? 'dark' : 'light';
  return mode;
}

/** Applies the theme as a `data-theme` attribute so CSS variables switch without re-rendering. */
export interface ThemeRoot {
  readonly dataset: Record<string, string | undefined>;
  readonly style: { colorScheme: string };
}

export function applyTheme(root: ThemeRoot, mode: ThemeMode, systemPrefersDark: boolean): void {
  const resolved = resolveTheme(mode, systemPrefersDark);
  root.dataset['theme'] = resolved;
  root.style.colorScheme = resolved;
}
