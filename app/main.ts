import {app, BrowserWindow, ipcMain, screen} from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { pathToFileURL } from 'url';

let win: BrowserWindow = null;

// Uma instância só por pasta de dados: duas janelas no mesmo banco não veem o que
// a outra fez (resultados lançados numa e não vistos na outra). Abrir o programa
// de novo só traz para a frente a janela que já está aberta.
const single_instance = app.requestSingleInstanceLock();
if (!single_instance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}
const args = process.argv.slice(1),
  // "npm start" abre o Electron com "--serve": a interface vem do servidor de
  // desenvolvimento do Angular (localhost:4200). Antes só era reconhecido o
  // texto exato "--serve --inspect=5858", que nenhum script passa; o app tentava
  // abrir dist/index.html (inexistente em desenvolvimento) e a tela ficava branca.
  serve = args.some(val => val === '--serve' || val.startsWith('--serve '));

// Endereço da interface Angular: servidor de desenvolvimento ou arquivos compilados.
function appUrl(query = ''): string {
  if (serve) {
    return 'http://localhost:4200/'.concat(query);
  }
  // Path when running electron executable
  let pathIndex = './index.html';
  if (fs.existsSync(path.join(__dirname, '../dist/index.html'))) {
    // Path when running electron in local folder
    pathIndex = '../dist/index.html';
  }
  // pathToFileURL: "new URL(path.join('file:', ...))" gerava "file:\C:\..." no Windows,
  // aceito pelo Node 16 do Electron 21 e recusado pelas versões novas.
  return pathToFileURL(path.join(__dirname, pathIndex)).href.concat(query);
}

// Ícone da janela: em desenvolvimento fica em dist/ (fora de app/); no programa
// empacotado, a pasta dist vai para a raiz do app.asar.
function appIconPath(): string {
  const dev = path.join(__dirname, '../dist/assets/xs-e.png');
  return fs.existsSync(dev) ? dev : path.join(__dirname, 'assets/xs-e.png');
}

// Janelas da interface: isoladas do Node e do Electron. A interface só fala com o
// processo principal pelo preload (app/preload.ts), nos canais do programa.
function interfaceWebPreferences() {
  return {
    preload: path.join(__dirname, 'preload.js'),
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
  };
}

// A interface não abre janelas novas nem sai das páginas do próprio programa.
function lockNavigation(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:') && !url.startsWith('http://localhost:4200')) event.preventDefault();
  });
}

let size;
let browser_window_opts;
let pdf_window;



function createWindow(): BrowserWindow {
  size = screen.getPrimaryDisplay().workAreaSize;

  browser_window_opts = {
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
    webPreferences: interfaceWebPreferences(),
    icon: appIconPath(),
  }

  // Create the browser window.
  win = new BrowserWindow(browser_window_opts);
  lockNavigation(win);

  if (serve) {
    const debug = require('electron-debug');
    debug();

    require('electron-reloader')(module);
    win.loadURL(appUrl());
  } else {
    win.loadURL(appUrl());
  }

  // Emitted when the window is closed.
  win.on('closed', () => {
    // Dereference the window object, usually you would store window
    // in an array if your app supports multi windows, this is the time
    // when you should delete the corresponding element.
    win = null;

    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  return win;
}

function createPdfWindow(): BrowserWindow {
  let window_to_PDF = new BrowserWindow({
    show: false,
    webPreferences: interfaceWebPreferences(),
  });//to just open the browser in background
  lockNavigation(window_to_PDF);

  if (!fs.existsSync(path.join(app.getPath('userData'), '__temp_reports'))) {
    fs.mkdirSync(path.join(app.getPath('userData'), '__temp_reports'));
  }

  return window_to_PDF;
}

// Janela do relatório: usa o visualizador de PDF do próprio Electron (Chromium).
// Antes era a biblioteca electron-pdf-window, abandonada, que trazia um PDF.js
// antigo (CVE-2024-4367) e dependia do evento "new-window", removido no Electron 22.
// A janela só mostra o PDF: sem acesso ao Node.
function createShowPdfWindow(): BrowserWindow {
  return new BrowserWindow({
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
    icon: browser_window_opts.icon,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
}


// Os relatórios buscam os dados por IPC depois de a página carregar; o tempo
// depende do tamanho do torneio. Espera o conteúdo parar de mudar (3 leituras
// iguais seguidas, a cada 200 ms, depois de pelo menos 500 ms), até 15 s.
async function waitForStableContent(win: BrowserWindow): Promise<void> {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  await sleep(500);
  let last = -1;
  let stable = 0;
  for (let elapsed = 500; elapsed < 15000 && stable < 3; elapsed += 200) {
    let size = -1;
    try {
      size = await win.webContents.executeJavaScript('document.body ? document.body.innerHTML.length : 0', true);
    } catch {
      return;
    }
    stable = (size === last && size > 0) ? stable + 1 : 0;
    last = size;
    if (stable < 3) await sleep(200);
  }
}
async function generateAndOpenPdf(angular_path){
  const pdf_url_angular = appUrl("?elec_route=".concat(angular_path));

  await pdf_window.loadURL(pdf_url_angular); //give the file link you want to display

  const options = {
    landscape: true,
    printBackground: false,
    pageSize: "A4" as const,
  };

  // Espera a página do relatório buscar os dados, gera o PDF e só então o abre.
  // Antes a janela abria num tempo fixo (1,5 s), às vezes antes de o arquivo
  // terminar de ser gravado, e o caminho do Windows ("C:...") virava um
  // endereço inválido.
  await waitForStableContent(pdf_window);
  const pdfPath = path.join(app.getPath('userData'), '__temp_reports', 'report.pdf');
  try {
    const data = await pdf_window.webContents.printToPDF(options);
    await fs.promises.writeFile(pdfPath, data);
  } catch (error) {
    console.error(`Failed to write PDF to ${pdfPath}: `, error);
    return;
  }

  let window_show_pdf = createShowPdfWindow();
  window_show_pdf.loadURL(pathToFileURL(pdfPath).href);
  window_show_pdf.setTitle("Relatório");
}

const event_controller = require("./controllers/event.controller")
const tournament_controller = require("./controllers/tournament.controller")
const player_controller = require("./controllers/player.controller")
const category_controller = require("./controllers/category.controller")
const round_controller = require("./controllers/round.controller")
const pairing_controller = require("./controllers/pairing.controller")
const standing_controller = require("./controllers/standing.controller")
const tiebreak_controller = require("./controllers/tiebreak.controller")
const rating_list_controller = require("./controllers/rating-list.controller")

const import_export_controller = require("./controllers/import-export.controller")

// Todos os handlers passam por aqui: o front sempre recebe { ok, error, message }.
const { wrapIpcMain } = require("./helpers/ipc.helper")
const database = require("./db/db")
const { runMigrations } = require("./db/migrations")
const safeIpcMain = wrapIpcMain(ipcMain, ["controller.import-export."])

try {
  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  // Added 400 ms to fix the black background issue while using transparent window. More detais at https://github.com/electron/electron/issues/15947
  app.on('ready', async () => {
    // Segunda instância: está fechando, não abre o banco nem janelas.
    if (!single_instance) return;
    pdf_window = await createPdfWindow();


    setTimeout(async () =>{
      // Cria/atualiza as tabelas antes de qualquer consulta (colunas novas em
      // bancos antigos). Ver app/db/migrations.js.
      try {
        const applied = await runMigrations(database)
        if (applied.length > 0) console.log("Migrações aplicadas: ".concat(applied.join(", ")))
      } catch (error) {
        console.error("Erro ao migrar o banco de dados:")
        console.error(error)
      }

      ipcMain.on('set-title', setTitle)
      event_controller.setEvents(safeIpcMain)
      tournament_controller.setEvents(safeIpcMain)
      category_controller.setEvents(safeIpcMain)
      player_controller.setEvents(safeIpcMain, generateAndOpenPdf)
      round_controller.setEvents(safeIpcMain)
      pairing_controller.setEvents(safeIpcMain, generateAndOpenPdf)
      standing_controller.setEvents(safeIpcMain, generateAndOpenPdf)
      tiebreak_controller.setEvents(safeIpcMain)
      rating_list_controller.setEvents(safeIpcMain)

      import_export_controller.setEvents(safeIpcMain)



      setTimeout(async () =>{
        createWindow();
      }, 400)
    }, 400)
  });

  // Quit when all windows are closed.
  app.on('window-all-closed', () => {
    // On OS X it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    // On OS X it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (single_instance && win === null) {
      createWindow();
    }
  });

} catch (e) {
  // Catch Error
  // throw e;
}

async function setTitle(event,title){
  if(title == ""){
    win.setTitle("XadrezSuíço Emparceirador")
  }else{
    win.setTitle(title.concat(" - XadrezSuíço Emparceirador"))
  }
}
