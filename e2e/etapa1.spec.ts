// Teste de ponta a ponta das correções da etapa 1, no programa de verdade:
// - cor do nº 1 na 1ª rodada por sorteio (aviso do sorteio e opção travada depois);
// - números iniciais pela ordenação do torneio (rating) e "Reordenar" travado depois;
// - confirmação ao alterar o resultado de uma rodada já seguida de outra.
// Rode com "npm run e2e" (faz o build antes). Usa uma pasta de dados temporária.
import { ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as PATH from 'path';
import * as FS from 'fs';
import * as OS from 'os';

const MAIN = PATH.join(__dirname, '../app/main.js');
// Inscritos do mais fraco para o mais forte.
const PLAYERS: [string, string][] = [['Ana', '1000'], ['Bruno', '1200'], ['Carla', '1400'], ['Davi', '1600']];

async function openApp(): Promise<{ app: ElectronApplication; win: Page; dir: string; errors: string[] }> {
  const dir = FS.mkdtempSync(PATH.join(OS.tmpdir(), 'xadrezsuico-e2e-etapa1-'));
  const app = await electron.launch({ args: [MAIN, `--user-data-dir=${dir}`] });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', e => errors.push('pageerror: ' + e.message));
  win.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await win.waitForSelector('app-home h1');
  return { app, win, dir, errors };
}

// Fecha o aviso (SweetAlert) pelo botão de confirmar e devolve o texto dele.
async function confirmSwal(win: Page): Promise<string> {
  const button = win.locator('.swal2-confirm');
  await button.waitFor({ state: 'visible', timeout: 20000 });
  const text = (await win.locator('.swal2-title, .swal2-html-container').allInnerTexts()).join(' | ');
  await button.click();
  await win.locator('.swal2-container').waitFor({ state: 'detached' });
  return text;
}

test('etapa 1: cor sorteada, números pelo rating e confirmação em rodada anterior', async () => {
  test.setTimeout(180000);
  const { app, win, dir, errors } = await openApp();
  try {
    await app.evaluate(({ dialog }, savePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: savePath })) as any;
    }, PATH.join(dir, 'evento.xzs'));

    await win.getByText('Novo Evento').click();
    await win.fill('#name', 'Evento Etapa 1');
    await win.fill('#date_start', '12122026');
    await win.fill('#date_finish', '12122026');
    await win.getByText('Definir Local para Salvar').click();
    await expect.poll(() => win.locator('input').evaluateAll(inputs => inputs.some(i => (i as HTMLInputElement).value.endsWith('evento.xzs'))))
      .toBe(true);
    await win.fill('#place', 'Rio Branco');
    await win.locator('button[type=submit]').click();
    expect(await confirmSwal(win)).toContain('Evento criado com sucesso');
    await win.waitForURL(/\/event\/.+\/dashboard/);

    await win.fill('#name', 'Torneio Etapa 1');
    await win.fill('#rounds_number', '3');
    await win.getByRole('button', { name: 'Salvar' }).click();
    expect(await confirmSwal(win)).toContain('Torneio criado com sucesso');
    await win.getByText('Torneio Etapa 1').first().click();

    // Cor inicial por sorteio (o suíço novo já ordena pelo rating FIDE).
    await win.getByRole('tab', { name: 'Configuração' }).click();
    await expect(win.locator('#initial_color')).toHaveValue('WHITE');
    await win.locator('#initial_color').selectOption('RANDOM');
    await win.locator('button[type=submit]', { hasText: 'Salvar' }).filter({ visible: true }).click();
    expect(await confirmSwal(win)).toMatch(/sucesso/i);

    await win.getByRole('tab', { name: 'Jogadores' }).click();
    for (const [name, rating] of PLAYERS) {
      await win.getByRole('button', { name: 'Novo Jogador' }).click();
      await win.waitForSelector('.modal #name');
      await win.fill('.modal #name', name);
      await win.fill('.modal #fide_rating', rating);
      await win.locator('.modal button[type=submit]').click();
      expect(await confirmSwal(win)).toContain('Jogador inserido com sucesso');
      await win.locator('.modal').waitFor({ state: 'detached' });
    }
    await expect(win.getByRole('button', { name: 'Reordenar Jogadores' })).toBeEnabled();

    // 1ª rodada: aviso do sorteio da cor.
    await win.getByRole('tab', { name: 'Emparceiramentos' }).click();
    await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
    expect(await confirmSwal(win)).toMatch(/Sorteio da cor: o nº 1 começa de (Brancas|Negras)/);
    const rows = win.locator('table.table tbody tr');
    await expect(rows).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await rows.nth(i).click();
      await win.getByRole('button', { name: '1 | 0', exact: true }).click();
    }

    // Depois da 1ª rodada: cor sorteada travada e números pelo rating, sem reordenar.
    await win.getByRole('tab', { name: 'Configuração' }).click();
    await expect(win.locator('#initial_color')).toBeDisabled();
    expect(['WHITE', 'BLACK']).toContain(await win.locator('#initial_color').inputValue());
    await win.getByRole('tab', { name: 'Jogadores' }).click();
    await expect(win.getByRole('button', { name: 'Reordenar Jogadores' })).toBeDisabled();
    const number_of = async (name: string) => (await win.locator('table.table tbody tr', { hasText: name }).first().locator('td').first().innerText()).trim();
    expect(await number_of('Davi')).toBe('1');
    expect(await number_of('Ana')).toBe('4');

    // 2ª rodada, depois volta à 1ª e tenta mudar um resultado: pede confirmação.
    await win.getByRole('tab', { name: 'Emparceiramentos' }).click();
    await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
    expect(await confirmSwal(win)).toContain('Rodada emparceirada com sucesso');
    await win.locator('#round_number').selectOption('1');
    await expect(rows).toHaveCount(2);
    const before = await rows.nth(0).innerText();
    await rows.nth(0).click();
    await win.getByRole('button', { name: '0 | 1', exact: true }).click();
    await expect(win.locator('.swal2-title')).toHaveText('Alterar resultado de rodada anterior?');
    // Seta para baixo com a janela aberta não pode mudar a mesa selecionada.
    await win.keyboard.press('ArrowDown');
    await win.locator('.swal2-cancel').click();
    await win.locator('.swal2-container').waitFor({ state: 'detached' });
    expect(await rows.nth(0).innerText()).toBe(before);

    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
