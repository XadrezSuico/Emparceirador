// Atualização dos jogadores do torneio pela lista de rating da FIDE ou pela
// lista nacional (CBX / federação). Ver helpers/rating-list.helper.js.
//
// Fluxo: chooseFile -> preview (lê a lista e mostra o que muda) -> apply
// (grava só os jogadores confirmados). A prévia fica guardada na memória até
// ser aplicada ou trocada por outra.
const { ipcMain, dialog, BrowserWindow } = require('electron');
const crypto = require('crypto');
const { withTransaction } = require('../db/transaction');

const Players = require('../models/player.model');
const Rounds = require('../models/round.model');
const ratingList = require('../helpers/rating-list.helper');

const ALLOWED_FIELDS = ['fide_rating', 'fide_id', 'nat_rating', 'nat_id', 'title', 'federation', 'sex'];
const previews = new Map();

module.exports.setEvents = (ipcMain) => {
  ipcMain.handle('controller.ratingList.chooseFile', chooseFile);
  ipcMain.handle('controller.ratingList.preview', preview);
  ipcMain.handle('controller.ratingList.apply', apply);
};
module.exports.preview = preview;
module.exports.apply = apply;

async function chooseFile(e) {
  const win = (e && e.sender && BrowserWindow.fromWebContents(e.sender)) || BrowserWindow.getFocusedWindow();
  const options = {
    title: 'Escolha a lista de rating',
    filters: [
      { name: 'Lista da FIDE ou planilha CSV', extensions: ['zip', 'txt', 'csv'] },
    ],
    properties: ['openFile'],
  };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) return { ok: 0, error: 0, canceled: 1 };
  return { ok: 1, error: 0, file_path: result.filePaths[0] };
}

async function preview(e, tournament_uuid, file_path, rating_type = 'STANDARD') {
  const players = (await Players.findAll({ where: { tournamentUuid: tournament_uuid } })).map((p) => p.get({ plain: true }));
  if (players.length === 0) return { ok: 0, error: 1, message: 'O torneio não tem jogadores.' };
  let result;
  try {
    result = await ratingList.compare(file_path, players, { rating_type });
  } catch (error) {
    return { ok: 0, error: 1, message: 'Não foi possível ler a lista: ' + error.message + '.' };
  }
  const rounds = await Rounds.count({ where: { tournamentUuid: tournament_uuid } });
  const token = crypto.randomUUID();
  previews.clear();
  previews.set(token, { tournament_uuid, changes: result.changes });
  return { ok: 1, error: 0, token, has_rounds: rounds > 0, ...result };
}

// accepted: uuids dos jogadores a atualizar (padrão: todos com mudança).
async function apply(e, token, accepted = null) {
  const stored = previews.get(token);
  if (!stored) return { ok: 0, error: 1, message: 'A prévia expirou: leia a lista de novo.' };
  const wanted = accepted ? new Set(accepted) : null;
  const changes = stored.changes.filter((c) => Object.keys(c.fields).length > 0 && (!wanted || wanted.has(c.player_uuid)));
  // withTransaction desfaz tudo se a função não devolver { ok: 1 }.
  const result = await withTransaction(async () => {
    for (const change of changes) {
      const values = {};
      for (const [key, [, after]] of Object.entries(change.fields)) {
        if (ALLOWED_FIELDS.includes(key)) values[key] = after;
      }
      await Players.update(values, { where: { uuid: change.player_uuid, tournamentUuid: stored.tournament_uuid } });
    }
    return { ok: 1, error: 0, updated: changes.length };
  });
  if (!result || result.ok !== 1) return { ok: 0, error: 1, message: 'Não foi possível atualizar os jogadores.' };
  previews.delete(token);
  if (changes.length > 0) ipcMain.emit('controller.tournaments.need_export', stored.tournament_uuid);
  return result;
}
