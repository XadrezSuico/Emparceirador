import {app, BrowserWindow, ipcMain, screen} from 'electron';
const PDFWindow = require('electron-pdf-window')
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { pathToFileURL } from 'url';

let win: BrowserWindow = null;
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
  return new URL(path.join('file:', __dirname, pathIndex)).href.concat(query);
}

let size;
let browser_window_opts;
let browser_window_pdf_opts;
let pdf_window;



function createWindow(): BrowserWindow {
  size = screen.getPrimaryDisplay().workAreaSize;

  browser_window_pdf_opts = {
    show: true,
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
    webPreferences: {
      nodeIntegration: true,
      allowRunningInsecureContent: (serve),
      contextIsolation: false,  // false if you want to run e2e test with Spectron
    },
  }
  browser_window_opts = {
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
    webPreferences: {
      nodeIntegration: true,
      allowRunningInsecureContent: (serve),
      contextIsolation: false,  // false if you want to run e2e test with Spectron
    },
    icon: __dirname + '/dist/assets/xs-e.png',
  }

  // Create the browser window.
  win = new BrowserWindow(browser_window_opts);

  if (serve) {
    console.log("serve: yes")
    const debug = require('electron-debug');
    debug();

    require('electron-reloader')(module);
    win.loadURL(appUrl());
  } else {
    console.log("serve: no")
    console.log(appUrl());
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
    webPreferences: {
      nodeIntegration: true,
      allowRunningInsecureContent: (serve),
      contextIsolation: false,  // false if you want to run e2e test with Spectron
    },
  });//to just open the browser in background


  var options = {
    landscape: true,
    marginsType: 0,
    printBackground: false,
    printSelectionOnly: false,
    pageSize: "A4",

    marginTop: "15px",
    marginBottom: "15px",
    marginLeft: "15px",
    marginRight: "15px",
  };

  // Use default printing options
  if (!fs.existsSync(path.join(app.getPath('userData'), '__temp_reports'))) {
    fs.mkdirSync(path.join(app.getPath('userData'), '__temp_reports'));
  }

  // window_to_PDF.webContents.on('did-finish-load', () => {
  //   setTimeout(() => {
  //     const pdfPath = path.join(app.getPath('userData'), '__temp_reports', 'report.pdf')
  //     console.log(window_to_PDF.webContents.toString())
  //     window_to_PDF.webContents.printToPDF(options).then(data => {
  //       fs.writeFile(pdfPath, data, (error) => {
  //         if (error) throw error
  //         console.log(`Wrote PDF successfully to ${pdfPath}`)
  //       })
  //     }).catch(error => {
  //       console.log(`Failed to write PDF to ${pdfPath}: `, error)
  //     })
  //   }, 500);
  // })

  return window_to_PDF;
}

function createShowPdfWindow() {
  const win = new PDFWindow(browser_window_opts)

  return win;
}

async function generateAndOpenPdf(angular_path){
  const pdf_url_angular = appUrl("?elec_route=".concat(angular_path));
  console.log(pdf_url_angular);

  await pdf_window.loadURL(pdf_url_angular); //give the file link you want to display

  var options = {
    landscape: true,
    marginsType: 0,
    printBackground: false,
    printSelectionOnly: false,
    pageSize: "A4",

    marginTop: "15px",
    marginBottom: "15px",
    marginLeft: "15px",
    marginRight: "15px",
  };

  // Espera a página do relatório buscar os dados, gera o PDF e só então o abre.
  // Antes a janela abria num tempo fixo (1,5 s), às vezes antes de o arquivo
  // terminar de ser gravado, e o caminho do Windows ("C:...") virava um
  // endereço inválido.
  await new Promise((resolve) => setTimeout(resolve, 500));
  const pdfPath = path.join(app.getPath('userData'), '__temp_reports', 'report.pdf');
  try {
    const data = await pdf_window.webContents.printToPDF(options);
    await fs.promises.writeFile(pdfPath, data);
    console.log(`Wrote PDF successfully to ${pdfPath}`);
  } catch (error) {
    console.log(`Failed to write PDF to ${pdfPath}: `, error);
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
    pdf_window = await createPdfWindow();


    setTimeout(async () =>{
      // Cria/atualiza as tabelas antes de qualquer consulta (colunas novas em
      // bancos antigos). Ver app/db/migrations.js.
      try {
        const applied = await runMigrations(database)
        if (applied.length > 0) console.log("Migrações aplicadas: ".concat(applied.join(", ")))
      } catch (error) {
        console.log("Erro ao migrar o banco de dados:")
        console.log(error)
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
    if (win === null) {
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
