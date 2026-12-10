// Teste de ponta a ponta do fluxo de um torneio, no programa de verdade (Electron
// com a interface já compilada: rode com "npm run e2e", que faz o build antes).
//
// Cria um evento, um torneio suíço com 5 jogadores, emparceira e lança os
// resultados de 2 rodadas (com ajustes manuais, inclusive um ausente no lugar
// do bye), tenta apagar (recusado) e retira um jogador,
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

      // Torneio novo: exceção de cor da FIDE e "Sobrenome, Nome" já vêm ligados.
      // Desligar a exceção e salvar.
      await win.getByRole('tab', { name: 'Configuração' }).click();
      const fide_option = win.locator('#fide_color_exception');
      await expect(fide_option).toBeChecked();
      await expect(win.locator('#names_surname_first')).toBeChecked();
      await fide_option.uncheck();
      await win.locator('button[type=submit]', { hasText: 'Salvar' }).filter({ visible: true }).click();
      expect(await confirmSwal(win)).toMatch(/sucesso/i);
      await win.getByRole('tab', { name: 'Jogadores' }).click();
      await win.getByRole('tab', { name: 'Configuração' }).click();
      await expect(win.locator('#fide_color_exception')).not.toBeChecked();

      // Alteração não salva: ao sair da Configuração o programa pergunta.
      await fide_option.check();
      await win.getByRole('tab', { name: 'Jogadores' }).click();
      await expect(win.locator('.swal2-title')).toHaveText('Salvar a configuração?');
      await win.getByRole('button', { name: 'Descartar alterações' }).click();
      await expect(win.getByRole('button', { name: 'Novo Jogador' })).toBeVisible();
      await win.getByRole('tab', { name: 'Configuração' }).click();
      await expect(win.locator('#fide_color_exception')).not.toBeChecked();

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
      // Jogadores de uma linha da tabela, na ordem em que aparecem (Brancas, Negras).
      const namesIn = (t: string) => PLAYERS.filter(p => t.includes(p)).sort((a, b) => t.indexOf(a) - t.indexOf(b));
      const opponents = new Map<string, string>();
      for (let round = 1; round <= ROUNDS; round++) {
        await win.getByText('Emparceiramentos').first().click();
        await win.getByRole('button', { name: 'Emparceirar Rodada' }).click();
        expect(await confirmSwal(win)).toContain('Rodada emparceirada com sucesso');
        const rows = win.locator('table.table tbody tr');
        await expect(rows).toHaveCount(3);
        // O bye dado pelo emparceiramento (antes dos ajustes manuais).
        const byeRows = (await rows.allInnerTexts()).filter(t => /BYE/.test(t));
        expect(byeRows, `rodada ${round}: um bye`).toHaveLength(1);
        byes.push(PLAYERS.find(p => byeRows[0].includes(p)) as string);
        if (round === 1) {
          // Ajuste manual do árbitro: inverte as cores da mesa 1 e troca o
          // jogador de Brancas dela com o de Brancas da mesa 2.
          const before = await rows.allInnerTexts();
          const [white1, black1] = namesIn(before[0]);
          const [white2] = namesIn(before[1]);
          await rows.nth(0).click();
          await win.getByRole('button', { name: 'Inverter cores' }).click();
          expect(await confirmSwal(win)).toContain('Emparceiramento ajustado');
          await expect.poll(async () => namesIn(await rows.nth(0).innerText()).join()).toBe([black1, white1].join());
          await rows.nth(0).click();
          await win.getByRole('button', { name: 'Trocar jogador' }).click();
          await win.locator('#swap-player-y').waitFor();
          expect(await confirmSwal(win)).toContain('Trocar de lugar com');
          expect(await confirmSwal(win)).toContain('Emparceiramento ajustado');
          await expect.poll(async () => namesIn(await rows.nth(0).innerText()).join()).toBe([white2, white1].join());
          await expect.poll(async () => namesIn(await rows.nth(1).innerText())[0]).toBe(black1);
        }
        if (round === 2) {
          // Trocar criando uma revanche: a tela avisa e, cancelando, nada muda.
          const current = (await rows.allInnerTexts()).map(t => /BYE|AUSENTE/.test(t) ? [] : namesIn(t));
          let swap: [number, string, string] | null = null;
          for (let i = 0; i < current.length && !swap; i++) {
            for (const a of current[i]) {
              const c = opponents.get(a);
              const j = current.findIndex((row, k) => k !== i && row.includes(c as string));
              if (c && j >= 0) swap = [i, current[i].find(p => p !== a) as string, c];
            }
          }
          expect(swap, 'existe troca que cria revanche').not.toBeNull();
          const [i, x, y] = swap as [number, string, string];
          await rows.nth(i).click();
          await win.getByRole('button', { name: 'Trocar jogador' }).click();
          for (const [id, name] of [['#swap-player-x', x], ['#swap-player-y', y]]) {
            await win.locator(id).selectOption({ label: await win.locator(`${id} option`, { hasText: name }).innerText() });
          }
          expect(await confirmSwal(win)).toContain('Trocar de lugar com');
          await expect(win.locator('.swal2-html-container')).toContainText('já se enfrentaram na rodada 1');
          await win.locator('.swal2-cancel').click();
          await win.locator('.swal2-container').waitFor({ state: 'detached' });
          expect((await rows.allInnerTexts()).map(t => /BYE|AUSENTE/.test(t) ? [] : namesIn(t))).toEqual(current);

          // Um jogador não veio: vai para o lugar do bye como ausente (0 ponto) e
          // o adversário dele joga com quem estava de bye (sem criar revanche).
          const now = await rows.allInnerTexts();
          const b = now.findIndex(t => /BYE/.test(t));
          const waiting = namesIn(now[b])[0];
          let target: [string, string] | null = null;
          for (const t of now.filter(row => !/BYE|AUSENTE/.test(row))) {
            const [w, bl] = namesIn(t);
            if (opponents.get(waiting) !== w) target = [bl, w];
            else if (opponents.get(waiting) !== bl) target = [w, bl];
            if (target) break;
          }
          expect(target, 'existe troca sem revanche').not.toBeNull();
          const [no_show, stays] = target as [string, string];
          await rows.nth(b).click();
          await win.getByRole('button', { name: 'Trocar jogador' }).click();
          await win.locator('#swap-player-y').selectOption({ label: await win.locator('#swap-player-y option', { hasText: no_show }).innerText() });
          await expect(win.locator('#swap-bye-box')).toBeVisible();
          await expect(win.locator('#swap-bye-name')).toHaveText(no_show);
          await win.locator('#swap-bye-outcome').selectOption('ABSENT');
          expect(await confirmSwal(win)).toContain('Trocar de lugar com');
          expect(await confirmSwal(win)).toContain('Emparceiramento ajustado');
          await expect(rows.filter({ hasText: 'AUSENTE' })).toContainText(no_show);
          await expect(rows.filter({ hasText: 'BYE' })).toHaveCount(0);
          const game = rows.filter({ hasText: waiting });
          await expect(game).toContainText(stays);
        }
        const texts = await rows.allInnerTexts();
        if (round === 1) {
          for (const row of texts.filter(t => !/BYE|AUSENTE/.test(t))) {
            const [w, b] = namesIn(row);
            opponents.set(w, b);
            opponents.set(b, w);
          }
        }
        for (let i = 0; i < texts.length; i++) {
          if (/BYE|AUSENTE/.test(texts[i])) continue;
          await rows.nth(i).click();
          await win.getByRole('button', { name: i % 2 ? '1/2 | 1/2' : '1 | 0', exact: true }).click();
          await expect(rows.nth(i)).toContainText(i % 2 ? '0.5 | 0.5' : '1 | 0');
        }
      }
      // Ninguém recebe bye duas vezes.
      expect(new Set(byes).size, 'byes: ' + byes.join(', ')).toBe(ROUNDS);

      // Cópias automáticas do início de cada rodada (evento e banco), na pasta de dados.
      const backups = FS.readdirSync(PATH.join(dir, 'backups'));
      for (let round = 1; round <= ROUNDS; round++) {
        expect(backups.filter(f => f.startsWith('evento_') && f.includes(`rodada-${round}`) && f.endsWith('.xadrezsuico-json')), `cópia do evento da rodada ${round}`).toHaveLength(1);
        expect(backups.filter(f => f.startsWith('banco_') && f.includes(`rodada-${round}`) && f.endsWith('.sqlite')), `cópia do banco da rodada ${round}`).toHaveLength(1);
      }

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
