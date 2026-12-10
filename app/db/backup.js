// Cópias automáticas de segurança.
//
// A cada rodada emparceirada (e antes de desfazer uma rodada) são gravadas, na
// pasta "backups" dos dados do programa (%APPDATA%\xadrezsuico-emparceirador\backups):
//
// - evento_<data>_<torneio>_<momento>.xadrezsuico-json: o evento como estava naquele
//   momento. Para voltar a ele, use "Importar Evento" e escolha esse arquivo;
// - banco_<data>_<torneio>_<momento>.sqlite: o banco inteiro (todos os eventos),
//   para recuperação manual se o banco principal se perder.
//
// Ficam as cópias mais recentes de cada tipo; as mais antigas são apagadas.
// Uma falha aqui nunca impede o emparceiramento: só é registrada no log.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const database = require('./db');
const { writeFileAtomic } = require('../helpers/safe-write.helper');

const KEEP_EVENT_FILES = 200;
const KEEP_DATABASE_FILES = 40;

// XZ_BACKUP_DIR: outra pasta (testes); "off" desliga as cópias (teste de estresse).
function backupDir() {
  return process.env.XZ_BACKUP_DIR || path.join(app.getPath('userData'), 'backups');
}

function stamp(date = new Date()) {
  const pad = (n, size = 2) => String(n).padStart(size, '0');
  return ''.concat(date.getFullYear(), '-', pad(date.getMonth() + 1), '-', pad(date.getDate()),
    '_', pad(date.getHours()), '-', pad(date.getMinutes()), '-', pad(date.getSeconds()), '-', pad(date.getMilliseconds(), 3));
}

// Trecho de nome de arquivo sem acentos nem caracteres proibidos no Windows.
function safeName(text) {
  const name = String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return name || 'sem-nome';
}

async function prune(dir, prefix, extension, keep) {
  const files = (await fs.promises.readdir(dir))
    .filter((name) => name.startsWith(prefix) && name.endsWith(extension))
    .sort();
  for (const name of files.slice(0, Math.max(0, files.length - keep))) {
    await fs.promises.unlink(path.join(dir, name)).catch(() => {});
  }
}

// Cópia consistente do banco inteiro, feita pela própria conexão (VACUUM INTO).
// Não pode rodar dentro de uma transação.
async function backupDatabase(label) {
  const dir = backupDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'banco_'.concat(stamp(), '_', label, '.sqlite'));
  await database.query("VACUUM INTO '".concat(file.replace(/'/g, "''"), "'"));
  await prune(dir, 'banco_', '.sqlite', KEEP_DATABASE_FILES);
  return file;
}

// O evento como está agora, no formato do "Importar Evento".
async function backupEvent(event_uuid, label) {
  const ImportExport = require('../controllers/import-export.controller');
  const EventsController = require('../controllers/event.controller');
  const file_obj = await ImportExport.buildEventFile(event_uuid);
  if (!file_obj) return null;
  // Ao restaurar, o evento volta a ser gravado no local escolhido pelo usuário.
  const event_request = await EventsController.get(null, event_uuid);
  if (event_request && event_request.ok === 1 && event_request.event.file_path) {
    file_obj.restore_file_path = event_request.event.file_path;
  }
  const dir = backupDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'evento_'.concat(stamp(), '_', label, '.xadrezsuico-json'));
  await writeFileAtomic(file, JSON.stringify(file_obj));
  await prune(dir, 'evento_', '.xadrezsuico-json', KEEP_EVENT_FILES);
  return file;
}

// Cópias do momento de um torneio (ex.: moment = "rodada-3"). Devolve os
// arquivos gravados; erros só vão para o log.
async function backupTournament(tournament, moment) {
  const label = safeName(tournament && tournament.name).concat('_', safeName(moment));
  const files = [];
  if (backupDir() === 'off') return files;
  try {
    if (tournament && tournament.event_uuid) {
      const file = await backupEvent(tournament.event_uuid, label);
      if (file) files.push(file);
    }
  } catch (error) {
    console.error('Cópia automática do evento falhou:', error);
  }
  try {
    files.push(await backupDatabase(label));
  } catch (error) {
    console.error('Cópia automática do banco falhou:', error);
  }
  return files;
}

module.exports = { backupTournament, backupDatabase, backupEvent, backupDir, safeName };
