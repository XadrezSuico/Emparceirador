// Uma instância só: abrir o programa de novo, com a mesma pasta de dados, não
// abre uma segunda janela no mesmo banco; a segunda instância fecha sozinha e a
// janela que já estava aberta continua.
import { _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import { spawn } from 'child_process';
import * as PATH from 'path';
import * as FS from 'fs';
import * as OS from 'os';

const MAIN = PATH.join(__dirname, '../app/main.js');

test('segunda instância fecha e a primeira continua aberta', async () => {
  test.setTimeout(60000);
  const dir = FS.mkdtempSync(PATH.join(OS.tmpdir(), 'xadrezsuico-e2e-unica-'));
  const app = await electron.launch({ args: [MAIN, `--user-data-dir=${dir}`] });
  try {
    const win = await app.firstWindow();
    await win.waitForSelector('app-home h1');

    // Mesmo executável do Electron que o Playwright abriu.
    const electronPath = app.process().spawnargs[0];
    const second = spawn(electronPath, [MAIN, `--user-data-dir=${dir}`], { stdio: 'ignore' });
    const code = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => { second.kill(); reject(new Error('a segunda instância não fechou')); }, 20000);
      second.on('exit', (c) => { clearTimeout(timer); resolve(c); });
    });
    expect(code).toBe(0);

    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => w.isVisible()).length)).toBe(1);
    await expect(win.locator('app-home h1')).toBeVisible();
  } finally {
    await app.close();
  }
});
