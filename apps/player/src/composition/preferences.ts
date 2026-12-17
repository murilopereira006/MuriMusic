import { LANGUAGES, type Language } from '@murimusic/i18n';
import {
  parseThemeMode,
  type PreferencesPort,
  type PreferencesView,
  type ThemeMode,
} from '@murimusic/ui';

/** Subset of `Storage`: preferences are not sensitive (no credentials) and may live in it. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PreferencesOptions {
  readonly storage: KeyValueStorage;
  readonly detectedLanguage: Language;
  readonly onTheme: (mode: ThemeMode) => void;
  readonly onLanguage: (language: Language) => void;
}

const THEME_KEY = 'muri.theme';
const LANGUAGE_KEY = 'muri.language';

function parseLanguage(value: string | null, fallback: Language): Language {
  return LANGUAGES.find((language) => language === value) ?? fallback;
}

export function createPreferences(options: PreferencesOptions): PreferencesPort {
  let view: PreferencesView = {
    theme: parseThemeMode(options.storage.getItem(THEME_KEY) ?? 'dark'),
    language: parseLanguage(options.storage.getItem(LANGUAGE_KEY), options.detectedLanguage),
  };
  const listeners = new Set<() => void>();
  const update = (next: PreferencesView): void => {
    view = next;
    listeners.forEach((listener) => {
      listener();
    });
  };
  return {
    getView: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setTheme(theme) {
      options.storage.setItem(THEME_KEY, theme);
      options.onTheme(theme);
      update({ ...view, theme });
    },
    setLanguage(language) {
      options.storage.setItem(LANGUAGE_KEY, language);
      options.onLanguage(language);
      update({ ...view, language });
    },
  };
}
