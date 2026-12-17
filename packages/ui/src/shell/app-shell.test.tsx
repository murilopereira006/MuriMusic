import { fireEvent } from '@testing-library/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { createI18n, I18nProvider } from '@murimusic/i18n';
import { describe, expect, it } from 'vitest';
import { AppShell, NAV_ITEMS } from './app-shell';

async function renderAt(path: string, language: 'pt-BR' | 'en' = 'pt-BR') {
  const i18n = await createI18n(language);
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppShell player={<div>mini-player</div>} />}>
            <Route path="/" element={<h1>Página inicial</h1>} />
            <Route path="/search" element={<h1>Página de busca</h1>} />
            <Route path="/library" element={<h1>Página da biblioteca</h1>} />
            <Route path="/settings" element={<h1>Página de ajustes</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nProvider>,
  );
}

describe('AppShell', () => {
  it('exposes the three main destinations plus settings in a labelled navigation', async () => {
    await renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(nav).toBeInTheDocument();
    expect(NAV_ITEMS.map((i) => i.to)).toEqual(['/', '/search', '/library', '/settings']);
    for (const name of ['Início', 'Buscar', 'Biblioteca', 'Configurações']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
  });

  it('marks the current destination for assistive technology', async () => {
    await renderAt('/library');
    expect(screen.getByRole('link', { name: 'Biblioteca' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Início' })).not.toHaveAttribute('aria-current');
  });

  it('renders the routed page inside a main landmark and the player slot', async () => {
    await renderAt('/search');
    expect(screen.getByRole('main')).toContainElement(
      screen.getByRole('heading', { name: 'Página de busca' }),
    );
    expect(screen.getByText('mini-player')).toBeInTheDocument();
  });

  it('navigates between pages', async () => {
    await renderAt('/');
    await userEvent.click(screen.getByRole('link', { name: 'Configurações' }));
    expect(screen.getByRole('heading', { name: 'Página de ajustes' })).toBeInTheDocument();
  });

  it('offers a skip link as the first focusable element', async () => {
    await renderAt('/');
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'Ir para o conteúdo' })).toHaveFocus();
  });

  it('is localized in English', async () => {
    await renderAt('/', 'en');
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Library' })).toBeInTheDocument();
  });

  it('moves focus to the content after navigating, not on first render', async () => {
    await renderAt('/');
    expect(screen.getByRole('main')).not.toHaveFocus();
    await userEvent.click(screen.getByRole('link', { name: 'Buscar' }));
    expect(screen.getByRole('main')).toHaveFocus();
  });
});

it('keeps the skip link inside the current route', async () => {
  await renderAt('/search');
  await userEvent.click(screen.getByText('Ir para o conteúdo'));
  expect(screen.getByRole('main')).toHaveFocus();
});

it('provides direct saved music links and a collapsible rail', async () => {
  await renderAt('/');
  expect(screen.getByRole('link', { name: 'Downloads' })).toHaveAttribute('href', '/downloads');
  await userEvent.click(screen.getByRole('button', { name: 'Recolher menu' }));
  expect(screen.getByRole('button', { name: 'Expandir menu' })).toBeInTheDocument();
});

it('returns to the previous route', async () => {
  await renderAt('/');
  await userEvent.click(screen.getByText('Buscar'));
  await userEvent.click(screen.getByRole('button', { name: 'Voltar' }));
  expect(screen.getByText('Página inicial')).toBeInTheDocument();
});

it('remembers the rail width and collapsed state', async () => {
  localStorage.clear();
  await renderAt('/');
  const width = screen.getByRole('slider', { name: 'Largura do menu' });
  await userEvent.click(width);
  fireEvent.change(width, { target: { value: '232' } });
  await userEvent.click(screen.getByRole('button', { name: 'Recolher menu' }));
  expect(localStorage.getItem('muri.rail.compact')).toBe('true');
  expect(localStorage.getItem('muri.rail.width')).toBe('232');
});
