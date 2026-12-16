import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { en } from './messages/en';
import { ptBR } from './messages/pt-BR';
import { createI18n, detectLanguage, I18nProvider, useT } from './index';

describe('catalogs', () => {
  it('have exactly the same keys in every language', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ptBR).sort());
  });

  it('never leave a message empty', () => {
    for (const catalog of [en, ptBR]) {
      for (const [key, value] of Object.entries(catalog)) expect(value.trim(), key).not.toBe('');
    }
  });

  it('keep interpolation placeholders aligned between languages', () => {
    const placeholders = (text: string): string[] =>
      [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] ?? '').sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(ptBR[key]), key).toEqual(placeholders(en[key]));
    }
  });
});

describe('detectLanguage', () => {
  it.each([
    [['pt-BR'], 'pt-BR'],
    [['pt-PT', 'en'], 'pt-BR'],
    [['en-US'], 'en'],
    [['fr-FR', 'en-GB'], 'en'],
    [['fr-FR'], 'en'],
    [[], 'en'],
  ] as const)('maps %j to %s', (languages, expected) => {
    expect(detectLanguage(languages)).toBe(expected);
  });
});

function Probe({ count }: { readonly count: number }) {
  const t = useT();
  return (
    <p>
      {t('nav.home')} | {t('tracks.count', { count })}
    </p>
  );
}

describe('I18nProvider and useT', () => {
  it('translates and pluralizes in Brazilian Portuguese', async () => {
    const i18n = await createI18n('pt-BR');
    render(
      <I18nProvider i18n={i18n}>
        <Probe count={1} />
      </I18nProvider>,
    );
    expect(screen.getByText('Início | 1 faixa')).toBeInTheDocument();
  });

  it('translates and pluralizes in English', async () => {
    const i18n = await createI18n('en');
    render(
      <I18nProvider i18n={i18n}>
        <Probe count={3} />
      </I18nProvider>,
    );
    expect(screen.getByText('Home | 3 tracks')).toBeInTheDocument();
  });

  it('switches language at runtime', async () => {
    const i18n = await createI18n('en');
    await i18n.changeLanguage('pt-BR');
    render(
      <I18nProvider i18n={i18n}>
        <Probe count={2} />
      </I18nProvider>,
    );
    expect(screen.getByText('Início | 2 faixas')).toBeInTheDocument();
  });
});
