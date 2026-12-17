import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { en } from './messages/en';
import { es } from './messages/es';
import { fr } from './messages/fr';
import { ptBR } from './messages/pt-BR';
import { LANGUAGES } from './index';
import { createI18n, detectLanguage, I18nProvider, useT } from './index';

describe('catalogs', () => {
  it('have exactly the same keys in every language', () => {
    for (const catalog of [ptBR, fr, es]) {
      expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
    }
  });

  it('offers every language in the selector with its own name', () => {
    expect(LANGUAGES).toEqual(['pt-BR', 'en', 'fr', 'es']);
    for (const catalog of [en, ptBR, fr, es]) {
      expect(catalog['language.fr']).toBe('Français');
      expect(catalog['language.es']).toBe('Español');
    }
  });

  it('actually translate: no French or Spanish message is left in English', () => {
    // Brand and unit-like strings legitimately stay the same.
    const same = new Set([
      'app.name',
      'album.by',
      'album.year',
      'player.volume', // volume (fr)
      'player.pause', // pause (fr)
      'search.albums', // albums (fr)
      'favorites.albums',
      'search.genres', // genres (fr)
      'library.playlists', // playlists (fr)
      'language.pt-BR',
      'language.en',
      'language.fr',
      'language.es',
      'size.mb', // MB / GB / KB / B (es)
      'size.gb',
      'size.kb',
      'size.b',
      'downloads.quality.normal', // identical in es
    ]);
    for (const catalog of [fr, es]) {
      const untranslated = (Object.keys(en) as (keyof typeof en)[]).filter(
        (key) => catalog[key] === en[key] && !same.has(key) && !en[key].startsWith('{{'),
      );
      expect(untranslated).toEqual([]);
    }
  });

  it('never leave a message empty', () => {
    for (const catalog of [en, ptBR, fr, es]) {
      for (const [key, value] of Object.entries(catalog)) expect(value.trim(), key).not.toBe('');
    }
  });

  it('keep interpolation placeholders aligned between languages', () => {
    const placeholders = (text: string): string[] =>
      [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] ?? '').sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      for (const catalog of [ptBR, fr, es]) {
        expect(placeholders(catalog[key]), key).toEqual(placeholders(en[key]));
      }
    }
  });
});

describe('detectLanguage', () => {
  it.each([
    [['pt-BR'], 'pt-BR'],
    [['pt-PT', 'en'], 'pt-BR'],
    [['en-US'], 'en'],
    [['fr-FR', 'en-GB'], 'fr'],
    [['fr-CA'], 'fr'],
    [['es-ES'], 'es'],
    [['es-419', 'pt-BR'], 'es'],
    [['de-DE'], 'en'],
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

  it('translates and pluralizes in French', async () => {
    const i18n = await createI18n('fr');
    render(
      <I18nProvider i18n={i18n}>
        <Probe count={2} />
      </I18nProvider>,
    );
    expect(screen.getByText('Accueil | 2 titres')).toBeInTheDocument();
  });

  it('translates and pluralizes in Spanish', async () => {
    const i18n = await createI18n('es');
    render(
      <I18nProvider i18n={i18n}>
        <Probe count={1} />
      </I18nProvider>,
    );
    expect(screen.getByText('Inicio | 1 pista')).toBeInTheDocument();
  });

  it('reports the active language, including French and Spanish', async () => {
    const i18n = await createI18n('fr');
    expect(i18n.language).toBe('fr');
  });
});
