import { describe, expect, it, vi } from 'vitest';
import { createPreferences, type KeyValueStorage } from './preferences';

function memory(
  initial: Record<string, string> = {},
): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe('createPreferences', () => {
  it('defaults to the dark theme and the detected language', () => {
    const prefs = createPreferences({
      storage: memory(),
      detectedLanguage: 'en',
      onTheme: vi.fn(),
      onLanguage: vi.fn(),
    });
    expect(prefs.getView()).toEqual({ theme: 'dark', language: 'en' });
  });

  it.each(['fr', 'es'] as const)('restores a stored %s language', (language) => {
    const prefs = createPreferences({
      storage: memory({ 'muri.language': language }),
      detectedLanguage: 'en',
      onTheme: vi.fn(),
      onLanguage: vi.fn(),
    });
    expect(prefs.getView().language).toBe(language);
  });

  it('restores stored choices and ignores invalid stored values', () => {
    const prefs = createPreferences({
      storage: memory({ 'muri.theme': 'dark', 'muri.language': 'klingon' }),
      detectedLanguage: 'pt-BR',
      onTheme: vi.fn(),
      onLanguage: vi.fn(),
    });
    expect(prefs.getView()).toEqual({ theme: 'dark', language: 'pt-BR' });
  });

  it('persists, applies and notifies on change with a new snapshot', () => {
    const storage = memory();
    const onTheme = vi.fn();
    const onLanguage = vi.fn();
    const prefs = createPreferences({ storage, detectedLanguage: 'pt-BR', onTheme, onLanguage });
    const listener = vi.fn();
    prefs.subscribe(listener);
    const before = prefs.getView();
    prefs.setTheme('light');
    prefs.setLanguage('en');
    expect(storage.data).toEqual({ 'muri.theme': 'light', 'muri.language': 'en' });
    expect(onTheme).toHaveBeenCalledWith('light');
    expect(onLanguage).toHaveBeenCalledWith('en');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(prefs.getView()).not.toBe(before);
    expect(prefs.getView()).toBe(prefs.getView());
  });
});
