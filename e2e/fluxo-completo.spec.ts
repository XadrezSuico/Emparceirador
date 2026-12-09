// Teste de ponta a ponta do fluxo de um torneio, no programa de verdade (Electron
// com a interface já compilada: rode com "npm run e2e", que faz o build antes).
//
// Cria um evento, um torneio suíço com 5 jogadores, emparceira e lança os
// resultados de 2 rodadas, tenta apagar (recusado) e retira um jogador,
// confere a classificação, gera o PDF e o arquivo
// exportado do evento; depois importa esse arquivo num perfil novo.
// Cada execução usa uma pasta de dados temporária: o banco real não é tocado.
import { ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as PATH from 'path';
import * as FS from 'fs';
import * as OS from 'os';

const MAIN = PATH.join(__dirname, '../app/main.js');
const PLAYERS = ['Ana', 'Bruno', 'Carla', 'Davi', 'Eva'];
const ROUNDS = 2;

interface Opened { app: ElectronApplication; win: Page; dir: string; errors: string[] }

async function openApp(): Promise<Opened> {
  const dir = FS.mkdtempSync(PATH.join(OS.tmpdir(), 'xadrezsuico-e2e-fluxo-'));
  const app = await electron.launch({ args: [MAIN, `--user-data-dir=${dir}`] });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', e => errors.push('pageerror: ' + e.message));
  win.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await win.waitForSelector('app-home h1');
  return { app, win, dir, errors };
}

// Confirma o aviso (SweetAlert) e devolve o texto dele.
async function confirmSwal(win: Page): Promise<string> {
  const button = win.locator('.swal2-confirm');
  await button.waitFor({ state: 'visible', timeout: 20000 });
  const text = (await win.locator('.swal2-title, .swal2-html-container').allInnerTexts()).join(' | ');
  await button.click();
  // Fechou, ou abriu outro aviso em seguida (o SweetAlert reaproveita o mesmo botão).
  await win.waitForFunction(previous => {
    const b = document.querySelector('.swal2-confirm') as HTMLElement | null;
    if (!b || b.offsetParent === null) return true;
    const now = Array.from(document.querySelectorAll('.swal2-title, .swal2-html-container'))
      .map(e => (e as HTMLElement).innerText).join(' | ');
    return now !== previous;
  }, text);
  return text;
}

// A janela nativa do sistema não pode ser usada no teste: o processo principal
// passa a responder com um arquivo da pasta temporária.
async function stubDialogs(app: ElectronApplication, savePath: string | null, openPath: string | null): Promise<void> {
  await app.evaluate(({ dialog, BrowserWindow }, paths) => {
    if (paths.savePath) dialog.showSaveDialog = (async () => ({ canceled: false, filePath: paths.savePath })) as any;
    if (paths.openPath) dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [paths.openPath] })) as any;
    // O controller de importação avisa a janela em foco.
    BrowserWindow.getAllWindows().forEach(w => { if (w.isVisible()) w.focus(); });
  }, { savePath, openPath });
}

test.describe.serial('Fluxo completo de um torneio', () => {
  let exported: string;

  test('evento, torneio suíço, 2 rodadas, classificação, PDF e exportação', async () => {
    test.setTimeout(240000);
    const { app, win, dir, errors } = await openApp();
    try {
      exported = PATH.join(dir, 'evento.xzs');
      await stubDialogs(app, exported, null);

      // A interface roda isolada: só a ponte do preload, sem Node.
      const bridge = await win.evaluate(() => ({
        require: typeof (window as any).require,
        process: typeof (window as any).process,
        bridge: Object.keys((window as any).xzElectron || {}).sort().join(','),
      }));
      expect(bridge).toEqual({ require: 'undefined', process: 'undefined', bridge: 'invoke,on,send' });
      const refused = await win.evaluate(() => (window as any).xzElectron.invoke('canal.qualquer').then(() => 'aceito', () => 'recusado'))
        .catch(() => 'recusado');
      expect(refused).toBe('recusado');

      // Evento
      await win.getByText('Novo Evento').click();
      await win.fill('#name', 'Evento Teste');
      await win.fill('#date_start', '08122026');
      await win.fill('#date_finish', '09122026');
      await win.getByText('Definir Local para Salvar').click();
      await expect.poll(() => win.locator('input').evaluateAll(inputs => inputs.some(i => (i as HTMLInputElement).value.endsWith('evento.xzs'))))
        .toBe(true);
      await win.fill('#place', 'Rio Branco');
      await win.locator('button[type=submit]').click();
      expect(await confirmSwal(win)).toContain('Evento criado com sucesso');
      await win.waitForURL(/\/event\/.+\/dashboard/);

      // Torneio suíço de 3 rodadas
      await win.fill('#name', 'Torneio Teste');
      await win.fill('#rounds_number', '3');
      await win.getByRole('button', { name: 'Salvar' }).click();
      expect(await confirmSwal(win)).toContain('Torneio criado com sucesso');
      await win.getByText('Torneio Teste').first().click();

      // Opção da exceção de cor da FIDE: desligada por padrão; ligar e salvar.
      await win.getByRole('tab', { name: 'Editar' }).click();
      const fide_option = win.locator('#fide_color_exception');
      await expect(fide_option).not.toBeChecked();
      await fide_option.check();
      await win.locator('button[type=submit]', { hasText: 'Salvar' }).filter({ visible: true }).click();
      expect(await confirmSwal(win)).toMatch(/sucesso/i);
      await win.getByRole('tab', { name: 'Jogadores' }).click();
      await win.getByRole('tab', { name: 'Editar' }).click();
      await expect(win.locator('#fide_color_exception')).toBeChecked();

      // Jogadores
      await win.getByText('Jogadores', { exact: false }).first().click();
      for (const name of PLAYERS) {
        await win.getByRole('button', { name: 'Novo Jogador' }).click();
        await win.waitForSelector('.modal #name');
        await win.fill('.modal #name', name);
        await win.locator('.modal button[type=submit]').click();
        expect(await confirmSwal(win)).toContain('Jogador inserido com sucesso');
        await win.locator('.modal').waitFor({ state: 'detached' });
      }

      // Rodadas: emparceira e lança os resultados (vitória das brancas e empate, alternados)
      const byes: string[] = [];
      for (let round = 1; round <= ROUNDS; round++) {
        await win.getByText('Emparceiramentos').first().click();
        await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
        expect(await confirmSwal(win)).toContain('Rodada emparceirada com sucesso');
        const rows = win.locator('table.table tbody tr');
        await expect(rows).toHaveCount(3);
        const texts = await rows.allInnerTexts();
        const byeRows = texts.filter(t => /BYE/.test(t));
        expect(byeRows, `rodada ${round}: um bye`).toHaveLength(1);
        byes.push(PLAYERS.find(p => byeRows[0].includes(p)) as string);
        for (let i = 0; i < texts.length; i++) {
          if (/BYE|AUSENTE/.test(texts[i])) continue;
          await rows.nth(i).click();
          await win.getByRole('button', { name: i % 2 ? '1/2 | 1/2' : '1 | 0', exact: true }).click();
          await expect(rows.nth(i)).toContainText(i % 2 ? '0.5 | 0.5' : '1 | 0');
        }
      }
      // Ninguém recebe bye duas vezes.
      expect(new Set(byes).size, 'byes: ' + byes.join(', ')).toBe(ROUNDS);

      // Jogador já emparceirado: "Apagar" é recusado (os adversários perderiam
      // pontos) e "Retirar" tira o jogador da rodada que falta.
      await win.getByText('Jogadores', { exact: false }).first().click();
      const evaRow = win.locator('table.table tbody tr', { hasText: 'Eva' });
      await evaRow.getByRole('button', { name: 'Apagar' }).click();
      expect(await confirmSwal(win)).toContain('remover o jogador');
      expect(await confirmSwal(win)).toContain('já foi emparceirado');
      await expect(evaRow).toHaveCount(1);
      await evaRow.getByRole('button', { name: 'Retirar' }).click();
      expect(await confirmSwal(win)).toContain('da rodada 3');
      expect(await confirmSwal(win)).toContain('retirado');

      // Classificação
      await win.getByRole('tab', { name: 'Resultados' }).click();
      await expect(win.getByRole('button', { name: 'Imprimir Relatório' })).toBeVisible();
      const standings = win.locator('table:visible').last();
      for (const name of PLAYERS) await expect(standings).toContainText(name);

      // Relatório em PDF: gerado na pasta de dados e aberto numa janela própria
      const pdfPath = PATH.join(dir, '__temp_reports', 'report.pdf');
      const pdfWindow = app.waitForEvent('window', { timeout: 30000 });
      await win.getByRole('button', { name: 'Imprimir Relatório' }).click();
      await pdfWindow;
      await expect.poll(() => FS.existsSync(pdfPath) && FS.readFileSync(pdfPath).subarray(0, 5).toString(), { timeout: 20000 }).toBe('%PDF-');

      // Arquivo exportado do evento (gravado depois de cada alteração)
      await expect.poll(() => {
        if (!FS.existsSync(exported)) return 'sem arquivo';
        const tournament = JSON.parse(FS.readFileSync(exported, 'utf8')).event.tournaments[0];
        const eva = tournament.players.find((p: any) => p.name === 'Eva');
        const out = eva && eva.rounds_out && eva.rounds_out[3];
        return [tournament.players.length, tournament.rounds.length,
          tournament.rounds.map((r: any) => r.pairings.filter((p: any) => p.have_result).length).join(','),
          out ? `rodada3=${out.status}` : 'sem rounds_out'].join(' ');
      }, { timeout: 20000 }).toBe(`${PLAYERS.length} ${ROUNDS} 3,3 rodada3=false`);

      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('importa o arquivo exportado num perfil novo', async () => {
    test.setTimeout(120000);
    const { app, win, errors } = await openApp();
    try {
      await stubDialogs(app, null, exported);
      await win.getByText('Importar Evento').click();
      expect(await win.locator('.swal2-html-container').innerText({ timeout: 20000 })).toContain('Evento importado');
      await win.locator('.swal2-confirm').click();
      await win.waitForURL(/\/event\/.+\/dashboard/);
      await expect(win.getByText('Torneio Teste').first()).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
