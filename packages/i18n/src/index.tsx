import i18next, { type i18n as I18nInstance } from 'i18next';

export type { I18nInstance };
import { I18nextProvider, useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import { en } from './messages/en';
import { es } from './messages/es';
import { fr } from './messages/fr';
import { ptBR } from './messages/pt-BR';

export const LANGUAGES = ['pt-BR', 'en', 'fr', 'es'] as const;
export type Language = (typeof LANGUAGES)[number];

type Keys = keyof typeof ptBR;
/** `tracks.count_one` / `tracks.count_other` are addressed as `tracks.count` with a `count`. */
type Base<K extends string> = K extends `${infer B}_${'one' | 'other'}` ? B : K;
export type MessageKey = Base<Keys>;
export type Translate = (
  key: MessageKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

/** First supported language among the user's preferences (pt, en, fr, es); English otherwise. */
export function detectLanguage(preferences: readonly string[]): Language {
  for (const preference of preferences) {
    const code = preference.toLowerCase();
    if (code.startsWith('pt')) return 'pt-BR';
    if (code.startsWith('en')) return 'en';
    if (code.startsWith('fr')) return 'fr';
    if (code.startsWith('es')) return 'es';
  }
  return 'en';
}

export async function createI18n(language: Language): Promise<I18nInstance> {
  const instance = i18next.createInstance();
  await instance.init({
    lng: language,
    fallbackLng: 'en',
    keySeparator: false,
    nsSeparator: false,
    resources: {
      en: { translation: en },
      'pt-BR': { translation: ptBR },
      fr: { translation: fr },
      es: { translation: es },
    },
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return instance;
}

export function I18nProvider({
  i18n,
  children,
}: {
  readonly i18n: I18nInstance;
  readonly children: ReactNode;
}) {
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

export function useT(): Translate {
  const { t } = useTranslation();
  return (key, vars) => t(key, vars ?? {});
}

export function useLanguage(): Language {
  const { i18n } = useTranslation();
  return LANGUAGES.find((language) => language === i18n.language) ?? 'en';
}
