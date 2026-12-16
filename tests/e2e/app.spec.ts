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
  await expect(page.getByRole('link', { name: /Criada no E2E/ })).toBeVisible();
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
