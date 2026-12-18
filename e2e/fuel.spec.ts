import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import { getChallenge } from '../src/challenges';
import { toChallengeDesign } from '../src/challenges/graph';

// Fail any test that throws in the page.
const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await use(errors);
    expect(errors).toEqual([]);
  }, { auto: true }],
});

async function addFromPalette(page: Page, tab: string, item: string, at: { x: number; y: number }) {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  const paletteItem = page.locator('.react-flow__panel [draggable="true"]').filter({ hasText: new RegExp(`^${item}$`) });
  await paletteItem.dragTo(page.locator('.react-flow__pane').first(), { targetPosition: at });
}

test('challenge list shows the four tracks and opens a challenge', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Desafios', level: 1 })).toBeVisible();
  await expect(page.getByText('0 de 42 aprovados')).toBeVisible();
  for (const track of ['Fundamentos', 'Entrevista', 'Sistemas de IA', 'Conserte']) {
    await expect(page.getByRole('tab', { name: new RegExp(track) })).toBeVisible();
  }
  await page.getByRole('tab', { name: /Sistemas de IA/ }).click();
  await page.getByRole('link', { name: /Assistente de Suporte com RAG/ }).click();
  await expect(page).toHaveURL(/\/desafios\/ia-assistente-suporte-rag$/);
  await expect(page.getByRole('heading', { name: /Assistente de Suporte com RAG/, level: 1 })).toBeVisible();
  await expect(page.getByText('Usar: LLM, Modelo de Embedding, Banco Vetorial')).toBeVisible();
});

test('a "Conserte" challenge opens on its broken design, with the outside-world limit locked', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: /Conserte/ }).click();
  await page.getByRole('link', { name: /Catálogo que Derrete/ }).click();
  await expect(page).toHaveURL(/\/desafios\/conserte-shard-quente$/);
  await expect(page.getByRole('note')).toContainText('começa com um desenho que reprova');
  // The client, the balancer, the API, the router and four shards.
  await expect(page.locator('.react-flow__node')).toHaveCount(8);
  await page.locator('.react-flow__node').filter({ hasText: 'Roteador (hash do id)' }).click();
  await expect(page.getByRole('slider', { name: 'Desbalanceamento de shard' })).toBeDisabled();
  await expect(page.getByText(/Fixo no desafio: é um limite do mundo de fora/)).toBeVisible();
});

test('a challenge starts with only the locked client, autosaves and restores the design', async ({ page }) => {
  await page.goto('/desafios/desafio-api-cotacao-moedas');
  const nodes = page.locator('.react-flow__node');
  // Start clean whatever an earlier run left: "Recomeçar" asks first.
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Recomeçar' }).click();
  await expect(nodes).toHaveCount(1);
  await expect(page.locator('.react-flow__node[data-id="users"]')).toBeVisible();

  // The traffic source cannot be reconfigured in a challenge.
  await page.locator('.react-flow__node[data-id="users"]').click();
  await expect(page.getByRole('slider', { name: 'Taxa base', exact: true })).toBeDisabled();
  // Scenario controls belong to the challenge.
  await expect(page.getByRole('combobox', { name: 'Perfil de carga' })).toHaveCount(0);

  await addFromPalette(page, 'Computação', 'Servidor', { x: 500, y: 300 });
  await expect(nodes).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: 'Salvo' })).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(nodes).toHaveCount(2);
});

test('evaluation reports each target and is kept in the history', async ({ page }) => {
  await page.goto('/desafios/desafio-upload-imagens');
  await page.getByRole('button', { name: 'Avaliar', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Resultado da avaliação' });
  await expect(panel.getByRole('heading', { name: /Reprovado/ })).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByText('Latência p95', { exact: true })).toBeVisible();
  await expect(panel.getByText('Taxa de sucesso', { exact: true })).toBeVisible();
  await expect(panel.getByText('faltando: CDN, Object Storage')).toBeVisible();
  await expect(panel.getByRole('cell', { name: 'reprovado' }).first()).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('link', { name: /Hospedagem de Imagens/ }).getByText('Em andamento')).toBeVisible();
});

test('reopening a challenge shows the earlier evaluations', async ({ page }) => {
  await page.goto('/desafios/desafio-web-crawler');
  await page.getByRole('button', { name: 'Avaliar', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Resultado da avaliação' }).getByRole('heading', { name: /Reprovado/ })).toBeVisible({ timeout: 20_000 });

  await page.reload();
  const history = page.getByRole('region', { name: 'Avaliações anteriores' });
  await expect(history.getByRole('cell', { name: 'reprovado' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Resultado da avaliação' })).toHaveCount(0);
});

test('an evaluation the API cannot record is kept and sent later', async ({ page }) => {
  const recordEvaluation = '**/api/attempts/desafio-checkout-saga/evaluations';
  await page.route(recordEvaluation, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await page.goto('/desafios/desafio-checkout-saga');
  await page.getByRole('button', { name: 'Avaliar', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Resultado da avaliação' });
  await expect(panel.getByRole('cell', { name: 'reprovado (aguardando envio)' })).toBeVisible({ timeout: 20_000 });

  // The API is back: the next visit to the list sends it and counts it.
  await page.unroute(recordEvaluation);
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Checkout/ }).getByText('Em andamento')).toBeVisible();
  await page.goto('/desafios/desafio-checkout-saga');
  const history = page.getByRole('region', { name: 'Avaliações anteriores' });
  await expect(history.getByRole('cell', { name: 'reprovado', exact: true })).toBeVisible();
  await expect(history.getByRole('cell', { name: 'reprovado (aguardando envio)' })).toHaveCount(0);
});

test('the reference solution opens read-only and leaves the design alone', async ({ page }) => {
  await page.goto('/desafios/desafio-encurtador-urls');
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await page.getByRole('button', { name: 'Ver solução de referência' }).click();
  const dialog = page.getByRole('dialog', { name: 'Solução de referência' });
  await dialog.getByRole('button', { name: 'Ver tudo de uma vez' }).click();
  await expect(dialog.locator('.react-flow__node')).toHaveCount(8);
  await expect(dialog.getByRole('tab', { name: 'Computação' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
});

test('the reference explains its decisions with pros, cons and alternatives', async ({ page }) => {
  await page.goto('/desafios/desafio-encurtador-urls');
  await page.getByRole('button', { name: 'Ver solução de referência' }).click();
  const dialog = page.getByRole('dialog', { name: 'Solução de referência' });
  await expect(dialog.getByRole('heading', { name: 'Por que este desenho' })).toBeVisible();
  // Hints first: the numbers, then the decisions, then which components carry them.
  await expect(dialog.getByRole('heading', { name: 'Contas a partir do enunciado' })).toBeVisible();
  await expect(dialog.getByRole('article')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Ver as decisões' }).click();
  const store = dialog.getByRole('article', { name: 'Banco dos links' });
  await expect(store.getByText('No desenho: Links (PostgreSQL)')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Ver o desenho de referência' }).click();
  await expect(store.getByText('No desenho: Links (PostgreSQL)')).toBeVisible();
  for (const section of ['Prós', 'Contras', 'Alternativas']) {
    await expect(store.getByRole('heading', { name: section })).toBeVisible();
  }
  await expect(store.getByText('Chave-valor sem líder (DynamoDB ou Cassandra)')).toBeVisible();
});

test('the free simulator saves a named design', async ({ page }) => {
  await page.goto('/simulador');
  await expect(page.getByRole('combobox', { name: 'Perfil de carga' })).toBeVisible();
  const title = `Três camadas ${Date.now()}`;
  await page.getByRole('textbox', { name: 'Título do desenho' }).fill(title);
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Salvo', { exact: true })).toBeVisible();
  await page.getByText(/Meus desenhos \(\d+\)/).click();
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await expect(page.getByRole('textbox', { name: 'Título do desenho' })).toHaveValue(title);
  await expect(page.locator('.react-flow__node')).toHaveCount(5);
});

// React Flow starts a node drag only once the pointer passes its 1 px drag
// threshold, and the node then follows the pointer from where it crossed it:
// the movement before that is not applied. A real mouse crosses it within a
// pixel or two; a first step of dx/10 would be lost whole, so nudge 2 px
// first, as a hand would.
const DRAG_NUDGE = 2;

async function dragBy(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  const length = Math.hypot(dx, dy) || 1;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + (dx / length) * DRAG_NUDGE, from.y + (dy / length) * DRAG_NUDGE);
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 5 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up();
}

async function box(locator: ReturnType<Page['locator']>) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element has no box');
  return b;
}

test('edges carry dots with the simulated flow only while it runs', async ({ page }) => {
  await page.goto('/simulador');
  const dots = page.locator('[data-testid^="flow-dots-"]');
  await expect(page.locator('.react-flow__edge')).toHaveCount(5);
  await expect(dots).toHaveCount(0);
  await page.getByRole('button', { name: 'Executar' }).click();
  await expect(dots).toHaveCount(5);
  await expect(dots.first().locator('circle').first()).toBeAttached();
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect(dots).toHaveCount(0);
});

/** Wait for a dialog to finish fading in: halfway, axe measures blended colors. */
async function fadedIn(dialog: ReturnType<Page['locator']>) {
  await expect.poll(() => dialog.evaluate((el) => {
    let opacity = 1;
    for (let e: Element | null = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    return opacity;
  })).toBe(1);
}

test('the simulation bar drives speed, load, note and share link', async ({ page, browser }) => {
  await page.goto('/simulador');
  const bar = page.getByRole('toolbar', { name: 'Controles da simulação' });
  const clock = async () => Number((await bar.getByTitle('Tempo simulado').innerText()).replace(/\D/g, ''));

  // The preset's 120 req/s become 1.000, and the canvas shows it.
  const load = bar.getByRole('textbox', { name: 'Outra carga' });
  await expect(load).toHaveValue('120 req/s');
  await bar.getByRole('button', { name: '1k req/s' }).click();
  await expect(load).toHaveValue('1.000 req/s');

  // At 100x the clock runs far ahead of real time; stopping zeroes it.
  await bar.getByRole('button', { name: '100x' }).click();
  await bar.getByRole('button', { name: 'Executar' }).click();
  await expect.poll(clock, { timeout: 10_000 }).toBeGreaterThan(100);
  await bar.getByRole('button', { name: 'Parar' }).click();
  await expect(bar.getByRole('button', { name: 'Executar' })).toBeVisible();
  expect(await clock()).toBe(0);

  // Repeating starts a run by itself.
  await bar.getByRole('button', { name: 'Repetir do início com esta semente' }).click();
  await expect.poll(clock).toBeGreaterThan(0);
  await bar.getByRole('button', { name: 'Pausar' }).click();

  await bar.getByRole('button', { name: 'Nota' }).click();
  const note = page.getByRole('textbox', { name: 'Nota do desenho' });
  await expect(note).toBeFocused();
  await note.fill('Premissa: 90% de leitura');
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);

  await bar.getByRole('button', { name: 'Compartilhar' }).click();
  const link = page.getByRole('textbox', { name: 'Link do desenho' });
  await expect(link).toHaveValue(/#desenho=/);
  const url = await link.inputValue();
  await fadedIn(page.getByRole('dialog', { name: 'Compartilhar desenho' }));
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(link).toHaveCount(0);
  expect((await new AxeBuilder({ page }).include('[role="toolbar"]').analyze()).violations).toEqual([]);

  // Someone else's browser opens the same design, load and note included.
  const other = await browser.newContext();
  const visitor = await other.newPage();
  await visitor.goto(url);
  await expect(visitor.getByRole('textbox', { name: 'Título do desenho' })).toHaveValue('Desenho compartilhado');
  await expect(visitor.getByRole('textbox', { name: 'Outra carga' })).toHaveValue('1.000 req/s');
  await expect(visitor.locator('.react-flow__edge')).toHaveCount(5);
  await visitor.getByRole('button', { name: /^Nota/ }).click();
  await expect(visitor.getByRole('textbox', { name: 'Nota do desenho' })).toHaveValue('Premissa: 90% de leitura');
  await other.close();

  await bar.getByRole('button', { name: 'Desafios' }).click();
  await page.getByRole('dialog').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/desafios\//);
  // The challenge owns the traffic and the seed, but not the speed.
  await expect(bar.getByRole('group', { name: 'Carga' })).toHaveCount(0);
  await expect(bar.getByRole('spinbutton', { name: 'Semente' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: '100x' })).toBeEnabled();
});

// Bug: hidden texts of the simulation bar escaped its scroll and made the page 1641 px wide.
test('on a phone only the simulation bar scrolls sideways, not the page', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/simulador');
  await expect(page.getByRole('toolbar', { name: 'Controles da simulação' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('a group frames components, follows them and survives a reload', async ({ page }) => {
  await page.goto('/simulador');
  // Mouse drags need the whole canvas on screen.
  const canvas = page.locator('.react-flow').first();
  await canvas.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.getByRole('button', { name: 'Grupo', exact: true }).click();
  const title = page.getByRole('textbox', { name: 'Nome do grupo' });
  await title.fill('Região A');
  await title.press('Enter');
  const group = page.locator('.react-flow__node').filter({ has: page.getByRole('group', { name: 'Grupo Região A' }) });
  await expect(group).toBeVisible();
  // Grab the group by its title, and move it left, away from the other
  // components: edges and components sit above the frame.
  const groupTitle = group.getByText('Região A', { exact: true });
  const grip = async () => {
    const t = await box(groupTitle);
    return { x: t.x + t.width / 2, y: t.y + t.height / 2 };
  };

  // Drop the database in the middle of the group: it joins it.
  const db = page.locator('.react-flow__node[data-id="db"]');
  const g = await box(group);
  const d = await box(db);
  await dragBy(page, { x: d.x + 20, y: d.y + 10 }, g.x + g.width / 2 - (d.x + d.width / 2), g.y + g.height / 2 - (d.y + d.height / 2));

  // Moving the group moves the database with it.
  const before = await box(db);
  const groupBefore = await box(group);
  await dragBy(page, await grip(), -150, 60);
  const groupAfter = await box(group);
  const after = await box(db);
  expect(Math.round(after.x - before.x)).toBe(Math.round(groupAfter.x - groupBefore.x));
  expect(Math.round(after.y - before.y)).toBe(Math.round(groupAfter.y - groupBefore.y));
  expect(groupBefore.x - groupAfter.x).toBeGreaterThan(20);

  // Resize from the bottom-right handle while selected.
  await page.mouse.click(...Object.values(await grip()) as [number, number]);
  const handle = group.locator('.react-flow__resize-control.handle.bottom.right');
  const h = await box(handle);
  await dragBy(page, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, 60, 40);
  const resized = await box(group);
  expect(resized.width).toBeGreaterThan(groupAfter.width + 20);

  // Color and fill opacity, from the palette next to the title.
  const frame = page.getByRole('group', { name: 'Grupo Região A' });
  await page.getByRole('button', { name: 'Cor e opacidade' }).click();
  const toolbar = page.getByRole('toolbar', { name: 'Cor e opacidade' });
  await toolbar.getByRole('radio', { name: 'Verde' }).click();
  await toolbar.getByRole('slider', { name: 'Opacidade do preenchimento' }).fill('30');
  await expect(toolbar.getByText('30%')).toBeVisible();
  await expect(frame).toHaveAttribute('data-color', 'green');
  await expect(frame).toHaveCSS('border-top-color', 'rgb(110, 231, 200)');

  // The local draft keeps the group, its name, its look and the database inside it.
  await page.reload();
  await expect(group).toBeVisible();
  await expect(frame).toHaveAttribute('data-color', 'green');
  await expect(frame).toHaveAttribute('data-opacity', '0.3');
  await expect(frame).toHaveCSS('border-top-color', 'rgb(110, 231, 200)');
  await canvas.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const reloadedGroup = await box(group);
  const reloadedDb = await box(db);
  expect(reloadedDb.x).toBeGreaterThan(reloadedGroup.x);
  expect(reloadedDb.x + reloadedDb.width).toBeLessThan(reloadedGroup.x + reloadedGroup.width);

  // Dragged out, the database no longer follows the group.
  await dragBy(page, { x: reloadedDb.x + 20, y: reloadedDb.y + 10 }, reloadedGroup.x + reloadedGroup.width - reloadedDb.x + 40, 0);
  const out = await box(db);
  expect(out.x).toBeGreaterThan(reloadedGroup.x + reloadedGroup.width);
  const groupStart = await box(group);
  await dragBy(page, await grip(), -60, 0);
  expect((await box(group)).x).toBeLessThan(groupStart.x - 20);
  expect(Math.round((await box(db)).x)).toBe(Math.round(out.x));

  // Deleting the group keeps the database.
  await page.mouse.click(...Object.values(await grip()) as [number, number]);
  await page.getByRole('button', { name: 'Excluir grupo (mantém os componentes)' }).click();
  await expect(group).toHaveCount(0);
  await expect(db).toBeVisible();
});

test('a mock interview runs on the clock: stages end by themselves, only forward, and the result comes at the end', async ({ page }) => {
  // The browser's clock drives the stages; Playwright moves it forward.
  await page.clock.install({ time: new Date('2026-12-18T19:00:00Z') });
  await page.goto('/');
  await page.getByRole('link', { name: 'Entrevista simulada' }).click();
  await expect(page.getByRole('heading', { name: 'Entrevista simulada', level: 1 })).toBeVisible();
  await page.getByRole('combobox', { name: 'Trilha' }).selectOption('core');
  await page.getByRole('combobox', { name: 'Dificuldade' }).selectOption('Fácil');
  await page.getByRole('button', { name: 'Sortear problema e começar' }).click();

  await expect(page).toHaveURL(/\/entrevista\/\d+$/);
  const stage = page.locator('[aria-current="step"]');
  await expect(stage).toHaveText('1. Requisitos');
  await expect(page.getByRole('timer')).toContainText('05:00');
  // The scale would give the estimate away.
  await expect(page.getByText('Escala', { exact: true })).toHaveCount(0);

  // Five minutes later the requirements end by themselves.
  await page.clock.fastForward('05:01');
  await expect(stage).toHaveText('2. Estimativas');
  await page.getByRole('textbox', { name: /Pico de/ }).fill('150 mil');
  await expect(page.getByText(/Lido como 150\.000/)).toBeVisible();
  await page.getByRole('button', { name: 'Avançar' }).click();

  await expect(stage).toHaveText('3. Desenho');
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Avaliar', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Voltar/ })).toHaveCount(0);

  // A reload does not pause the clock: the design still runs out on time.
  await page.reload();
  await expect(stage).toHaveText('3. Desenho');
  await page.clock.fastForward('25:01');
  await expect(stage).toHaveText('4. Aprofundamento');
  await expect(page.getByRole('heading', { name: 'Pergunta do entrevistador' })).toBeVisible();

  await page.getByRole('button', { name: 'Avançar' }).click();
  await expect(stage).toHaveText('5. Resultado');
  // Only the locked client was drawn: both evaluations fail.
  await expect(page.getByRole('heading', { name: 'Desenho: reprovado' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Aprofundamento: reprovado' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Estimativa do pico/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver solução de referência' })).toBeVisible();

  await page.getByRole('link', { name: 'Fazer outra entrevista' }).click();
  await expect(page.getByText(/Desenho reprovado · aprofundamento reprovado · estimativa/)).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('a challenge is usable with the touch layout', async ({ page }) => {
    await page.goto('/desafios/desafio-feed-rede-social');
    await expect(page.getByRole('heading', { name: /Timeline de uma Rede Social/, level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Componentes' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Avaliar', exact: true })).toBeVisible();
  });
});

/** Serious and critical WCAG 2.1 A/AA violations on the page as it stands, one line each. */
async function accessibilityViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
}

test.describe('accessibility', () => {
  test('the challenge list has no serious violations', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Desafios', level: 1 })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test('a challenge and its reference dialog have no serious violations', async ({ page }) => {
    await page.goto('/desafios/desafio-encurtador-urls');
    await expect(page.getByRole('button', { name: 'Avaliar', exact: true })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Ver solução de referência' }).click();
    const dialog = page.getByRole('dialog', { name: 'Solução de referência' });
    await expect(dialog).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Ver tudo de uma vez' }).click();
    await expect(dialog.locator('.react-flow__node').first()).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test('the mock interview has no serious violations', async ({ page }) => {
    await page.goto('/entrevista');
    await expect(page.getByRole('heading', { name: 'Entrevista simulada', level: 1 })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Sortear problema e começar' }).click();
    await expect(page.getByRole('timer')).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'Avançar' }).click();
    await expect(page.getByRole('textbox', { name: /Pico de/ })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    // Leave no interview running for the tests after this one.
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Encerrar entrevista' }).click();
    await expect(page).toHaveURL(/\/entrevista$/);
    await expect(page.getByText('Encerrada antes do fim')).toBeVisible();
  });

  test('the free simulator has no serious violations', async ({ page }) => {
    await page.goto('/simulador');
    await expect(page.locator('.react-flow__node').first()).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});

// Last on purpose: the first test counts 0 approved challenges.
test('a design that meets every target is approved and counts on the list', async ({ page }) => {
  const challenge = getChallenge('desafio-votacao-reality-show')!;
  // The reference stands in for a design the user drew and the page autosaved.
  const design = toChallengeDesign(challenge.simulation, challenge.simulation.reference);
  expect((await page.request.put(`/api/attempts/${challenge.id}`, { data: { design } })).ok()).toBe(true);

  await page.goto(`/desafios/${challenge.id}`);
  await page.getByRole('button', { name: 'Avaliar', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Resultado da avaliação' });
  await expect(panel.getByRole('heading', { name: /Aprovado/ })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByLabel('não cumprida')).toHaveCount(0);
  await expect(panel.getByRole('cell', { name: 'aprovado', exact: true }).first()).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('link', { name: /Votação de Reality Show/ }).getByText('Aprovado', { exact: true })).toBeVisible();
  await expect(page.getByText('1 de 42 aprovados')).toBeVisible();
});
