// Teste de ponta a ponta da etapa 3, no programa de verdade:
// - suíço acelerado (Baku): opção na edição, aviso do grupo de cima e 1ª rodada
//   dentro de cada grupo;
// - exportação em Excel (.xlsx) e HTML (copiados para e2e/screenshots);
// - todos-contra-todos em turno e returno.
// Rode com "npm run e2e" (faz o build antes). Usa uma pasta de dados temporária.
import { ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as PATH from 'path';
import * as FS from 'fs';
import * as OS from 'os';

const MAIN = PATH.join(__dirname, '../app/main.js');
const SHOTS = PATH.join(__dirname, 'screenshots');

const PLAYERS: [string, string][] = [
  ['Ana Souza', '2000'], ['Bruno Lima', '1900'], ['Carla Dias', '1800'], ['Davi Rocha', '1700'],
  ['Eva Nunes', '1600'], ['Fábio Melo', '1500'], ['Gil Torres', '1400'], ['Helena Paz', '1300'],
];

async function openApp(): Promise<{ app: ElectronApplication; win: Page; dir: string; errors: string[] }> {
  const dir = FS.mkdtempSync(PATH.join(OS.tmpdir(), 'xadrezsuico-e2e-etapa3-'));
  const app = await electron.launch({ args: [MAIN, `--user-data-dir=${dir}`] });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', e => errors.push('pageerror: ' + e.message));
  win.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await win.waitForSelector('app-home h1');
  return { app, win, dir, errors };
}

async function confirmSwal(win: Page): Promise<string> {
  const button = win.locator('.swal2-confirm');
  await button.waitFor({ state: 'visible', timeout: 30000 });
  const text = (await win.locator('.swal2-title, .swal2-html-container').allInnerTexts()).join(' | ');
  await button.click();
  await win.locator('.swal2-container').waitFor({ state: 'detached' });
  return text;
}

// Diálogos de salvar: o arquivo do evento, a planilha e a página vão para a pasta temporária.
async function mockDialogs(app: ElectronApplication, dir: string): Promise<{ xlsx: string; html: string }> {
  const paths = { event: PATH.join(dir, 'evento.xzs'), xlsx: PATH.join(dir, 'torneio.xlsx'), html: PATH.join(dir, 'torneio.html') };
  await app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async (...args: any[]) => {
      const title = String((args[args.length - 1] || {}).title || '');
      return { canceled: false, filePath: title.includes('Excel') ? p.xlsx : (title.includes('HTML') ? p.html : p.event) };
    }) as any;
  }, paths);
  return paths;
}

async function createEvent(win: Page, name: string): Promise<void> {
  await win.getByText('Novo Evento').click();
  await win.fill('#name', name);
  await win.fill('#date_start', '12122026');
  await win.fill('#date_finish', '12122026');
  await win.getByText('Definir Local para Salvar').click();
  await expect.poll(() => win.locator('input').evaluateAll(inputs => inputs.some(i => (i as HTMLInputElement).value.endsWith('evento.xzs'))))
    .toBe(true);
  await win.fill('#place', 'Rio Branco');
  await win.locator('button[type=submit]').click();
  expect(await confirmSwal(win)).toContain('Evento criado com sucesso');
  await win.waitForURL(/\/event\/.+\/dashboard/);
}

async function addPlayers(win: Page, players: [string, string][]): Promise<void> {
  await win.getByRole('tab', { name: 'Jogadores' }).click();
  for (const [name, rating] of players) {
    await win.getByRole('button', { name: 'Novo Jogador' }).click();
    await win.waitForSelector('.modal #name');
    await win.fill('.modal #name', name);
    await win.fill('.modal #fide_rating', rating);
    const option = await win.locator('.modal #category option', { hasText: 'Absoluto' }).first().getAttribute('value');
    await win.locator('.modal #category').selectOption(option);
    await win.locator('.modal button[type=submit]').click();
    expect(await confirmSwal(win)).toContain('Jogador inserido com sucesso');
    await win.locator('.modal').waitFor({ state: 'detached' });
  }
}

async function saveEdit(win: Page): Promise<void> {
  await win.locator('button[type=submit]', { hasText: 'Salvar' }).filter({ visible: true }).click();
  expect(await confirmSwal(win)).toMatch(/sucesso/i);
}

test('etapa 3: suíço acelerado (Baku) e exportação em Excel e HTML', async () => {
  test.setTimeout(300000);
  const { app, win, dir, errors } = await openApp();
  try {
    const files = await mockDialogs(app, dir);
    await createEvent(win, 'Festival Etapa 3');

    await win.fill('#name', 'Aberto Acelerado');
    await win.fill('#rounds_number', '5');
    await win.getByRole('button', { name: 'Salvar' }).click();
    expect(await confirmSwal(win)).toContain('Torneio criado com sucesso');
    await win.getByText('Aberto Acelerado').first().click();

    // Aceleração Baku: com 5 rodadas, 1 ponto virtual nas rodadas 1-2 e ½ na 3.
    await win.getByRole('tab', { name: 'Configuração' }).click();
    await win.locator('#acceleration').selectOption('BAKU');
    await expect(win.locator('#acceleration ~ small')).toContainText('1 ponto virtual nas rodadas 1 a 2 e ½ ponto nas rodadas 3');
    await saveEdit(win);
    await expect(win.getByText('Suíço em 5 rodada(s), acelerado (Baku)')).toBeVisible();

    await addPlayers(win, PLAYERS);

    // 1ª rodada: GA (nºs 1-4) e GB (5-8) jogam entre si: 1×3, 4×2, 5×7, 8×6.
    await win.getByRole('tab', { name: 'Emparceiramentos' }).click();
    await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
    expect(await confirmSwal(win)).toContain('Aceleração Baku: grupo de cima com os nºs 1 a 4');
    const rows = win.locator('table.table tbody tr');
    await expect(rows).toHaveCount(4);
    const boards = (await rows.allInnerTexts()).map(t => (t.match(/\((\d+)\)/g) || []).map(n => Number(n.replace(/\D/g, ''))));
    expect(boards).toEqual([[1, 3], [4, 2], [5, 7], [8, 6]]);
    await win.screenshot({ path: PATH.join(SHOTS, 'etapa3-baku-rodada1.png') });

    for (let round = 1; round <= 2; round++) {
      if (round > 1) {
        await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
        await confirmSwal(win);
        await expect(rows).toHaveCount(4);
      }
      for (let i = 0; i < 4; i++) {
        await rows.nth(i).click();
        await win.getByRole('button', { name: '1 | 0', exact: true }).click();
      }
    }

    // Exportação.
    await win.getByRole('tab', { name: 'Resultados' }).click();
    for (const [button, file] of [['Exportar Excel', files.xlsx], ['Exportar HTML', files.html]]) {
      await win.getByRole('button', { name: button }).click();
      await expect(win.locator('.swal2-title')).toHaveText('Arquivo salvo', { timeout: 30000 });
      expect(await confirmSwal(win)).toContain(PATH.basename(file));
    }
    const xlsx = FS.readFileSync(files.xlsx);
    expect(xlsx.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(xlsx.includes(Buffer.from('xl/worksheets/sheet1.xml'))).toBe(true);
    const html = FS.readFileSync(files.html, 'utf8');
    expect(html).toContain('<h1>Festival Etapa 3</h1>');
    expect(html).toContain('Aberto Acelerado — Até a rodada 2');
    for (const title of ['Classificação', 'Tabela cruzada', 'Rodada 1', 'Rodada 2', 'Jogadores']) expect(html).toContain('>' + title + '</h3>');
    expect(html).toContain('Melo, Fábio'); // "Sobrenome, Nome" ligado por padrão
    FS.mkdirSync(SHOTS, { recursive: true });
    FS.copyFileSync(files.xlsx, PATH.join(SHOTS, 'etapa3-torneio.xlsx'));
    FS.copyFileSync(files.html, PATH.join(SHOTS, 'etapa3-torneio.html'));

    // A página exportada, aberta numa janela.
    const [page] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(({ BrowserWindow }, file) => { new BrowserWindow({ width: 1100, height: 900 }).loadFile(file); }, files.html),
    ]);
    await page.waitForLoadState();
    await expect(page.locator('h3#classificacao')).toBeVisible();
    await page.screenshot({ path: PATH.join(SHOTS, 'etapa3-pagina-html.png'), fullPage: true });

    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('etapa 3: todos-contra-todos em turno e returno', async () => {
  test.setTimeout(300000);
  const { app, win, dir, errors } = await openApp();
  try {
    await mockDialogs(app, dir);
    await createEvent(win, 'Festival Turno e Returno');

    await win.locator('#tournament_type').selectOption('SCHURING');
    await win.fill('#name', 'Fechado');
    await win.getByRole('button', { name: 'Salvar' }).click();
    expect(await confirmSwal(win)).toContain('Torneio criado com sucesso');
    await win.getByText('Fechado').first().click();

    await win.getByRole('tab', { name: 'Configuração' }).click();
    await win.locator('#double_round_robin').check();
    await saveEdit(win);
    await expect(win.getByText('Todos-contra-todos, turno e returno')).toBeVisible();

    await addPlayers(win, PLAYERS.slice(0, 4));
    await win.getByRole('tab', { name: 'Emparceiramentos' }).click();
    await win.getByRole('button', { name: 'Emparceirar Torneio' }).click();
    await confirmSwal(win);
    // 4 jogadores: 3 rodadas por turno, 6 no total.
    // (o seletor de rodadas começa em 0)
    await expect(win.locator('#round_number option')).toHaveText(['0', '1', '2', '3', '4', '5', '6']);
    await expect(win.getByRole('heading', { name: 'Rodada Atual: 6' })).toBeVisible();
    // O edital fica travado depois do emparceiramento.
    await win.getByRole('tab', { name: 'Configuração' }).click();
    await expect(win.locator('#double_round_robin')).toBeDisabled();
    await expect(win.locator('#double_round_robin')).toBeChecked();

    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test('nomes como "Sobrenome, Nome" (opção do torneio)', async () => {
  test.setTimeout(300000);
  const { app, win, dir, errors } = await openApp();
  try {
    await mockDialogs(app, dir);
    await createEvent(win, 'Festival Nomes');
    await win.fill('#name', 'Aberto Nomes');
    await win.fill('#rounds_number', '3');
    await win.getByRole('button', { name: 'Salvar' }).click();
    expect(await confirmSwal(win)).toContain('Torneio criado com sucesso');
    await win.getByText('Aberto Nomes').first().click();

    // Ligado por padrão em torneio novo.
    await win.getByRole('tab', { name: 'Configuração' }).click();
    await expect(win.locator('#names_surname_first')).toBeChecked();

    await addPlayers(win, [['João Pedro Almeida', '2000'], ['João Pedro', '1900'], ['José Almeida Filho', '1800'], ['Oliveira, Ana', '1700']]);
    // Lista de jogadores: nomes no formato pedido; o cadastrado não muda.
    await expect(win.locator('table').getByText('Almeida, João Pedro')).toBeVisible();

    await win.getByRole('tab', { name: 'Emparceiramentos' }).click();
    await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
    await confirmSwal(win);
    const pairings_table = win.getByLabel('Emparceiramentos').locator('tbody');
    const text = await pairings_table.innerText();
    for (const name of ['Almeida, João Pedro', 'Pedro, João', 'Almeida Filho, José', 'Oliveira, Ana']) expect(text).toContain(name);
    expect(text).not.toContain('João Pedro Almeida');
    await win.screenshot({ path: PATH.join(SHOTS, 'nomes-sobrenome-primeiro.png') });

    // Desligando a opção, volta ao nome como foi digitado.
    await win.getByRole('tab', { name: 'Configuração' }).click();
    await win.locator('#names_surname_first').uncheck();
    await saveEdit(win);
    await win.getByRole('tab', { name: 'Emparceiramentos' }).click();
    await expect(pairings_table).toContainText('João Pedro Almeida');

    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
