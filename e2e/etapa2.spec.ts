// Teste de ponta a ponta da etapa 2, no programa de verdade:
// - título, federação e sexo no cadastro do jogador;
// - prêmios por categoria e na classificação geral;
// - atualização pela lista de rating da FIDE (prévia e confirmação);
// - tabela cruzada e premiação em PDF (copiados para e2e/screenshots);
// - exportação do TRF da FIDE.
// Rode com "npm run e2e" (faz o build antes). Usa uma pasta de dados temporária.
import { ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as PATH from 'path';
import * as FS from 'fs';
import * as OS from 'os';

const MAIN = PATH.join(__dirname, '../app/main.js');
const SHOTS = PATH.join(__dirname, 'screenshots');

// [nome, rating, título, federação, sexo, categoria]
const PLAYERS: [string, string, string, string, string, string][] = [
  ['Ana Souza', '1900', 'WFM', 'BRA', 'F', 'Absoluto'],
  ['Bruno Lima', '1800', '', 'BRA', 'M', 'Absoluto'],
  ['Carla Dias', '1500', '', 'BRA', 'F', 'Sub-14'],
  ['Davi Rocha', '1400', '', 'BRA', 'M', 'Sub-14'],
  ['Eva Nunes', '1300', '', 'BRA', 'F', 'Sub-14'],
];

// Trecho no formato da lista da FIDE (players_list_foa.txt).
const FIDE_LIST = [
  'ID Number      Name                                                         Fed Sex Tit  WTit OTit           FOA SRtng SGm SK RRtng RGm Rk BRtng BGm BK B-day Flag',
  '2100099        Lima, Bruno                                                  BRA M   FM                           1850  0   20 1820  0   20 0     0   0  1990      ',
].join('\r\n') + '\r\n';

async function openApp(): Promise<{ app: ElectronApplication; win: Page; dir: string; errors: string[] }> {
  const dir = FS.mkdtempSync(PATH.join(OS.tmpdir(), 'xadrezsuico-e2e-etapa2-'));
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

// Clica no botão do relatório e copia o PDF gerado para e2e/screenshots.
async function savePdf(app: ElectronApplication, win: Page, button: string, name: string): Promise<void> {
  const user_data = await app.evaluate(({ app: electron_app }) => electron_app.getPath('userData'));
  const pdf = PATH.join(user_data, '__temp_reports', 'report.pdf');
  const before = FS.existsSync(pdf) ? FS.statSync(pdf).mtimeMs : 0;
  const windows = app.windows().length;
  await win.getByRole('button', { name: button, exact: true }).click();
  await expect.poll(() => (FS.existsSync(pdf) ? FS.statSync(pdf).mtimeMs : 0), { timeout: 30000 }).toBeGreaterThan(before);
  await expect.poll(() => app.windows().length, { timeout: 30000 }).toBeGreaterThan(windows);
  FS.mkdirSync(SHOTS, { recursive: true });
  FS.copyFileSync(pdf, PATH.join(SHOTS, name));
}

test('etapa 2: cadastro FIDE, lista de rating, premiação, tabela cruzada e TRF', async () => {
  test.setTimeout(300000);
  const { app, win, dir, errors } = await openApp();
  try {
    const list_file = PATH.join(dir, 'players_list_foa.txt');
    FS.writeFileSync(list_file, FIDE_LIST);
    const trf_file = PATH.join(dir, 'torneio.trf');
    await app.evaluate(({ dialog }, paths) => {
      dialog.showSaveDialog = (async (...args: any[]) => {
        const options = args[args.length - 1] || {};
        return { canceled: false, filePath: String(options.title || '').includes('TRF') ? paths.trf : paths.event };
      }) as any;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [paths.list] })) as any;
    }, { event: PATH.join(dir, 'evento.xzs'), trf: trf_file, list: list_file });

    await win.getByText('Novo Evento').click();
    await win.fill('#name', 'Festival Etapa 2');
    await win.fill('#date_start', '12122026');
    await win.fill('#date_finish', '12122026');
    await win.getByText('Definir Local para Salvar').click();
    await expect.poll(() => win.locator('input').evaluateAll(inputs => inputs.some(i => (i as HTMLInputElement).value.endsWith('evento.xzs'))))
      .toBe(true);
    await win.fill('#place', 'Rio Branco');
    await win.locator('button[type=submit]').click();
    expect(await confirmSwal(win)).toContain('Evento criado com sucesso');
    await win.waitForURL(/\/event\/.+\/dashboard/);

    await win.fill('#name', 'Aberto');
    await win.fill('#rounds_number', '3');
    await win.getByRole('button', { name: 'Salvar' }).click();
    expect(await confirmSwal(win)).toContain('Torneio criado com sucesso');
    await win.getByText('Aberto').first().click();

    // Premiação: 1 prêmio na geral (um prêmio por jogador).
    await win.getByRole('tab', { name: 'Configuração' }).click();
    // Este teste confere os nomes como foram digitados ("Bruno Lima").
    await win.locator('#names_surname_first').uncheck();
    await win.fill('#general_prizes', '1');
    await expect(win.locator('#prize_policy')).toHaveValue('ONE_PRIZE');
    await win.locator('button[type=submit]', { hasText: 'Salvar' }).filter({ visible: true }).click();
    expect(await confirmSwal(win)).toMatch(/sucesso/i);

    // Categoria Sub-14 com 2 prêmios.
    await win.getByRole('tab', { name: 'Categorias' }).click();
    await win.getByRole('button', { name: 'Nova Categoria' }).click();
    await win.fill('.modal #name', 'Sub-14');
    await win.fill('.modal #abbr', 'S14');
    await win.fill('.modal #prizes', '2');
    await win.locator('.modal button[type=submit]').click();
    await win.locator('.modal').waitFor({ state: 'detached' });
    await expect(win.locator('table tbody tr', { hasText: 'Sub-14' }).locator('td').nth(2)).toHaveText('2');

    await win.getByRole('tab', { name: 'Jogadores' }).click();
    for (const [name, rating, title, fed, sex, category] of PLAYERS) {
      await win.getByRole('button', { name: 'Novo Jogador' }).click();
      await win.waitForSelector('.modal #name');
      await win.fill('.modal #name', name);
      await win.fill('.modal #fide_rating', rating);
      if (title) await win.locator('.modal #title').selectOption(title);
      await win.fill('.modal #federation', fed);
      await win.locator('.modal #sex').selectOption(sex);
      const option = await win.locator('.modal #category option', { hasText: category }).first().getAttribute('value');
      await win.locator('.modal #category').selectOption(option);
      await win.locator('.modal button[type=submit]').click();
      expect(await confirmSwal(win)).toContain('Jogador inserido com sucesso');
      await win.locator('.modal').waitFor({ state: 'detached' });
    }

    // Lista da FIDE: Bruno é achado pelo nome; prévia e confirmação.
    await win.getByRole('button', { name: 'Atualizar pela Lista de Rating' }).click();
    await win.locator('.swal2-select').selectOption('STANDARD');
    await win.locator('.swal2-confirm').click();
    await expect(win.locator('.swal2-title')).toHaveText('Prévia da atualização', { timeout: 30000 });
    const preview = await win.locator('.swal2-html-container').innerText();
    expect(preview).toContain('Bruno Lima');
    expect(preview).toContain('achado pelo nome');
    expect(preview).toMatch(/Rating FIDE: 1800 → 1850/);
    await win.screenshot({ path: PATH.join(SHOTS, 'etapa2-previa-lista-rating.png') });
    await win.locator('.swal2-confirm').click();
    await expect(win.locator('.swal2-title')).toHaveText('Pronto', { timeout: 30000 });
    expect(await confirmSwal(win)).toContain('1 jogador(es) atualizado(s)');
    await expect(win.locator('table.table tbody tr', { hasText: 'Bruno Lima' }).first()).toContainText('FM');

    // Duas rodadas: Brancas vencem em todas as mesas.
    await win.getByRole('tab', { name: 'Emparceiramentos' }).click();
    const rows = win.locator('table.table tbody tr');
    for (let round = 1; round <= 2; round++) {
      await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
      await confirmSwal(win);
      await expect(rows).toHaveCount(3);
      for (let i = 0; i < 3; i++) {
        const text = await rows.nth(i).innerText();
        if (/bye|ausente/i.test(text)) continue;
        await rows.nth(i).click();
        await win.getByRole('button', { name: '1 | 0', exact: true }).click();
      }
    }

    // Relatórios.
    await win.getByRole('tab', { name: 'Resultados' }).click();
    await savePdf(app, win, 'Tabela Cruzada', 'etapa2-tabela-cruzada.pdf');
    await savePdf(app, win, 'Premiação', 'etapa2-premiacao.pdf');

    // TRF da FIDE.
    await win.getByRole('button', { name: 'Exportar TRF' }).click();
    await win.fill('#trf_federation', 'bra');
    await win.fill('#trf_chief', 'Árbitro Teste');
    await win.locator('.swal2-confirm').click();
    await expect(win.locator('.swal2-title')).toHaveText('Arquivo salvo', { timeout: 30000 });
    expect(await confirmSwal(win)).toContain('torneio.trf');
    const trf = FS.readFileSync(trf_file, 'latin1');
    FS.copyFileSync(trf_file, PATH.join(SHOTS, 'etapa2-torneio.trf'));
    const lines = trf.split('\r\n');
    expect(lines[0]).toBe('012 Festival Etapa 2 - Aberto');
    expect(lines).toContain('032 BRA');
    expect(lines).toContain('102 Arbitro Teste');
    expect(lines).toContain('062 5');
    // A FIDE pede "Sobrenome, Nome" no TRF.
    const bruno = lines.find(l => l.includes('Lima, Bruno'));
    expect(bruno.slice(9, 13)).toBe('m FM');
    expect(bruno.slice(48, 52)).toBe('1850');
    expect(bruno.slice(57, 68).trim()).toBe('2100099');
    expect(lines.filter(l => l.startsWith('001')).length).toBe(5);

    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
