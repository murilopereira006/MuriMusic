import { describe, expect, it } from 'vitest';
import { applyTheme, resolveTheme, parseThemeMode } from './theme';

describe('theme', () => {
  it('resolves explicit modes and follows the system for "system"', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('parses stored values and falls back to system for anything unknown', () => {
    expect(parseThemeMode('dark')).toBe('dark');
    expect(parseThemeMode('light')).toBe('light');
    expect(parseThemeMode('system')).toBe('system');
    expect(parseThemeMode('neon')).toBe('system');
    expect(parseThemeMode(null)).toBe('system');
  });

  it('applies the resolved theme to the root element', () => {
    const root = { dataset: {} as Record<string, string | undefined>, style: { colorScheme: '' } };
    applyTheme(root, 'system', true);
    expect(root.dataset['theme']).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    applyTheme(root, 'light', true);
    expect(root.dataset['theme']).toBe('light');
  });
});
