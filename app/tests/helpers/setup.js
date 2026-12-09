// Prepara o ambiente dos testes do backend: banco SQLite em memória e um
// Electron simulado (os controllers só usam ipcMain e app.getPath).
//
// Precisa ser importado ANTES de qualquer controller ou model.
const Module = require('module');
const path = require('path');
const Sequelize = require('sequelize');

const APP_DIR = path.join(__dirname, '..', '..');

// Cópias automáticas (db/backup.js) vão para uma pasta temporária, nunca para app/.
if (!process.env.XZ_BACKUP_DIR) {
  const backup_dir = require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'xz-backups-'));
  process.env.XZ_BACKUP_DIR = backup_dir;
  process.on('exit', () => require('fs').rmSync(backup_dir, { recursive: true, force: true }));
}

// XZ_TEST_DB=caminho/arquivo.sqlite roda os testes num arquivo, como no programa
// (lá as transações usam uma conexão separada; em memória a conexão é uma só).
const database = new Sequelize({
  dialect: 'sqlite',
  storage: process.env.XZ_TEST_DB || ':memory:',
  logging: false,
  retry: { max: 10, match: [/SQLITE_BUSY/] },
});

// app/db/db.js grava em app.getPath('userData'); nos testes usamos o banco em memória.
const dbPath = require.resolve(path.join(APP_DIR, 'db', 'db.js'));
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: database };

const handlers = {};
const ipcMain = {
  handle: (channel, handler) => { handlers[channel] = handler; },
  on() {},
  once() {},
  addListener() {},
  removeListener() {},
  removeHandler() {},
  // need_export grava o arquivo do evento em disco: ignorado nos testes.
  emit() {},
};

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') {
    return { ipcMain, app: { getPath: () => APP_DIR }, dialog: {}, BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [], fromWebContents: () => null } };
  }
  return originalLoad.call(this, request, ...rest);
};

function controller(name) {
  return require(path.join(APP_DIR, 'controllers', name + '.controller.js'));
}
function model(name) {
  return require(path.join(APP_DIR, 'models', name + '.js'));
}

// Carrega os controllers na mesma ordem do main.ts, registra os handlers IPC
// e cria as tabelas.
async function bootstrap({ quiet = true } = {}) {
  if (quiet) console.log = () => {};
  const controllers = {
    events: controller('event'),
    tournaments: controller('tournament'),
    players: controller('player'),
    categories: controller('category'),
    rounds: controller('round'),
    pairings: controller('pairing'),
    standings: controller('standing'),
    tiebreaks: controller('tiebreak'),
  };
  model('event.model');
  for (const c of Object.values(controllers)) c.setEvents(ipcMain, () => {});
  await database.query('PRAGMA foreign_keys = ON');
  await database.sync();
  return controllers;
}

async function createEvent() {
  const Events = model('event.basic.model');
  return Events.create({ name: 'Evento de teste', time_control: 'RPD', place: 'Local', date_start: new Date(), date_finish: new Date() });
}

async function createTournament(controllers, event_uuid, overrides = {}) {
  const result = await controllers.tournaments.create(null, event_uuid, {
    name: 'Torneio de teste',
    tournament_type: 'SWISS',
    rounds_number: 5,
    ordering_sequence: ['ALPHABETICAL'],
    tiebreaks: ['XZT_002'],
    ...overrides,
  });
  if (!result || result.ok !== 1) throw new Error('falha ao criar torneio');
  return result.data.uuid;
}

// UUID da primeira categoria do torneio (todo torneio novo nasce com "Absoluto").
async function defaultCategory(controllers, tournament_uuid) {
  const list = await controllers.categories.listFromTournament(null, tournament_uuid);
  if (!list || list.ok !== 1 || list.categories.length === 0) throw new Error('torneio sem categoria');
  return list.categories[0].uuid;
}

module.exports = { database, handlers, bootstrap, model, createEvent, createTournament, defaultCategory };
