import { expect, test, type Page } from '@playwright/test';

const SERVER = 'http://127.0.0.1:4533';

async function resetServer(download = true, share = true): Promise<void> {
  await fetch(`${SERVER}/__state?download=${download ? '1' : '0'}&share=${share ? '1' : '0'}`, {
    method: 'POST',
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Endereço do servidor').fill(SERVER);
  await page.getByLabel('Usuário', { exact: true }).fill('ana');
  await page.getByLabel('Senha', { exact: true }).fill('senha-de-teste');
  const insecure = page.getByRole('checkbox', { name: /http/i });
  if (await insecure.count()) await insecure.check();
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
}

test.beforeEach(async () => {
  await resetServer();
});

test('signs in against a local server and shows the home screen', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
});

test('searches, opens an album and starts playback in the mini player', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Buscar' }).click();
  await page.getByRole('searchbox').fill('Primeira');
  await expect(page.getByRole('region', { name: 'Músicas' })).toBeVisible();
  await page.getByRole('button', { name: 'Tocar Primeira Faixa' }).click();
  await expect(page.getByRole('region', { name: 'Player' })).toContainText('Primeira Faixa');
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect(page.getByRole('button', { name: 'Reproduzir' })).toBeVisible();
});

test('favorites a song and finds it in Favoritos', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Favoritar Primeira Faixa' }).click();
  await expect(
    page.getByRole('button', { name: 'Remover Primeira Faixa dos favoritos' }),
  ).toBeVisible();
  await page.goto('/#/favorites');
  await expect(page.getByRole('button', { name: 'Tocar Primeira Faixa' })).toBeVisible();
});

test('creates a playlist from the library', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Biblioteca' }).click();
  await page.getByRole('button', { name: 'Nova playlist' }).click();
  await page.getByLabel('Nome da playlist').fill('Criada no E2E');
  await page.getByRole('button', { name: 'Criar' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: /Criada no E2E/ })).toBeVisible();
});

test('shows an album, its lyrics in the player and keyboard shortcuts', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Tocar Segunda Faixa' }).click();
  await page.getByRole('link', { name: 'Abrir player completo' }).click();
  await page.getByRole('button', { name: 'Mostrar letra' }).click();
  await expect(page.getByRole('button', { name: 'Primeira linha' })).toBeVisible();
  await page.locator('body').press('?');
  await expect(page.getByRole('dialog', { name: 'Atalhos de teclado' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('body').press(' ');
});

test('creates a share link for an album', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Compartilhar' }).click();
  await page.getByRole('button', { name: 'Criar link' }).click();
  await expect(page.getByLabel('Link de compartilhamento')).toHaveValue(/\/share\/e2e$/);
});

test('downloads an album for offline use and shows it in storage settings', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Baixar', exact: true }).click();
  await expect(page.getByText(/Baixadas|Disponível offline/)).toBeVisible();
  await page.goto('/#/downloads');
  await expect(page.getByRole('heading', { name: 'Downloads e armazenamento' })).toBeVisible();
});

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`has no horizontal overflow at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await signIn(page);
    for (const route of ['/', '/search', '/library', '/settings', '/downloads']) {
      await page.goto(`/#${route}`);
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `route ${route} at ${String(width)}px`).toBeLessThanOrEqual(0);
    }
  });
}

test('production styles lay out navigation and keep it in the viewport', async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole('navigation');
  await expect(nav).toHaveCSS('display', 'flex', { timeout: 1500 });
  await expect(nav).toHaveCSS('flex-direction', 'column');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav).toHaveCSS('flex-direction', 'row');
  await expect(nav).toBeInViewport({ ratio: 1 });
});

test('opens the playing track alongside browsing', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Tocar Primeira Faixa' }).click();
  await page.getByRole('button', { name: 'Painel de reprodução' }).click({ timeout: 2000 });
  await expect(page.getByRole('complementary')).toContainText('Primeira Faixa');
});

test('double click on track metadata starts playback', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByText('Primeira Faixa', { exact: true }).dblclick();
  await expect(page.getByRole('region', { name: 'Player' })).toContainText('Primeira Faixa', {
    timeout: 1500,
  });
});

test('download a playlist with one action', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/playlist/pl-1');
  await page.getByRole('button', { name: 'Baixar', exact: true }).click({ timeout: 2000 });
  await expect(page.getByText(/Baixadas|Disponível offline/)).toBeVisible();
});

test('save a track from its action menu', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Mais ações para Primeira Faixa' }).click();
  await page.getByRole('dialog').getByText('Baixar', { exact: true }).click();
  await expect(page.getByText('Disponível offline')).toBeVisible({ timeout: 2000 });
});

test('playlists are reachable from the sidebar', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('navigation').getByText('Favoritas do teste')).toBeVisible({
    timeout: 2000,
  });
});

test('downloaded music remains listed after disconnect', async ({ page, context }) => {
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Baixar', exact: true }).click();
  await expect(page.getByText('Disponível offline')).toBeVisible();
  await context.setOffline(true);
  await page.goto('/#/downloads');
  await expect(page.getByRole('button', { name: 'Tocar Primeira Faixa' })).toBeVisible({
    timeout: 2000,
  });
});

test('focus, search history and replay', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Buscar' }).click();
  const input = page.getByRole('searchbox');
  await input.fill('Primeira');
  await input.press('Enter');
  await page.getByRole('button', { name: 'Limpar busca' }).click();
  await page.getByRole('button', { name: 'Primeira', exact: true }).click({ timeout: 2000 });
  await expect(input).toHaveValue('Primeira');
});

test('mobile player expands without duplicate playback controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Tocar Primeira Faixa' }).click();
  await page.getByRole('link', { name: 'Abrir player completo' }).click();
  await expect(page.getByRole('heading', { name: 'Primeira Faixa' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pausar' })).toHaveCount(1, { timeout: 1500 });
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeInViewport();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(page.getByRole('region', { name: 'Player' })).toBeVisible();
});

test('desktop keyboard can reach search and activate the result', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Buscar' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('searchbox')).toBeFocused({ timeout: 1500 });
  await page.keyboard.type('Primeira');
  const track = page.getByRole('button', { name: 'Tocar Primeira Faixa' });
  await track.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
});

test('desktop header takes the user directly to a focused search', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'O que você quer ouvir?' }).click({ timeout: 2000 });
  await expect(page.getByRole('searchbox')).toBeFocused();
});

test('library view and sort order survive navigation', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/library');
  await page.getByRole('button', { name: 'Grade' }).click({ timeout: 2000 });
  await page.getByRole('combobox', { name: 'Ordenar playlists' }).selectOption('name');
  await page.goto('/#/');
  await page.goto('/#/library');
  await expect(page.getByRole('button', { name: 'Grade' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('combobox', { name: 'Ordenar playlists' })).toHaveValue('name');
});

test('visual reference for first launch and signed-in desktop', async ({ page }) => {
  test.skip(
    process.env['PLAYWRIGHT_CHANNEL'] !== 'bundled',
    'Pinned container fonts and Chromium required',
  );
  await page.goto('/');
  await page.getByLabel('Endereço do servidor').waitFor();
  await expect(page).toHaveScreenshot('login.png');
  await signIn(page);
  await page.getByRole('navigation').getByText('Favoritas do teste').waitFor();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveScreenshot('home.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page).toHaveScreenshot('mobile-home.png');
});

test('download quality, keyboard seeking and queue access', async ({ page }) => {
  await signIn(page);
  await page.goto('/#/downloads');
  const high = page.getByRole('radio', { name: /256 kbps/ });
  await high.check();
  await page.goto('/#/settings');
  await page.getByRole('main').getByRole('link', { name: 'Downloads e armazenamento' }).click();
  await expect(high).toBeChecked();
  await page.goto('/#/album/album-X');
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Player' });
  await bar.getByRole('button', { name: 'Pausar' }).click();
  const seek = bar.getByRole('slider', { name: 'Posição da faixa' });
  await seek.press('ArrowRight');
  await expect(seek).toHaveAttribute('aria-valuenow', '1');
  await bar.getByRole('link', { name: 'Abrir fila' }).click();
  await expect(page.getByRole('region', { name: 'A seguir' })).toBeVisible();
});

test('invalid sign-in is recoverable with keyboard focus', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByLabel('Endereço do servidor')).toHaveAttribute('aria-invalid', 'true');
  await signIn(page);
});
