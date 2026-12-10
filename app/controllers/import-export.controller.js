const { dialog, BrowserWindow } = require('electron')
const crypto = require('crypto')
const fs = require('fs')
const { afterCommit, withTransaction } = require('../db/transaction');
const { writeFileAtomic } = require('../helpers/safe-write.helper');

const { uuid } = require('uuidv4');

const EventsController = require("./event.controller");
const TournamentsController = require("./tournament.controller");
const PlayersController = require("./player.controller");
const RoundsController = require("./round.controller");
const PairingsController = require("./pairing.controller");
const CategoriesController = require("./category.controller");

const TournamentDTO = require("../dto/tournament.dto")
const PlayerDTO = require("../dto/player.dto")
const RoundsDTO = require("../dto/round.dto")
const PairingsDTO = require("../dto/pairing.dto")
const Pairings = require('../models/pairing.model');

module.exports.setEvents = (ipcMain) => {
  ipcMain.handle('controller.import-export.open_import_dialog', open_file_dialog)
  ipcMain.handle('controller.import-export.save_file_dialog', save_file_dialog)
  ipcMain.handle('controller.import-export.export_event', export_event)
  ipcMain.handle('controller.import-export.test', test)

  ipcMain.addListener("controller.import-export.export_event", export_event);

  ipcMain.handle('controller.import-export.import_event', import_event)

}

module.exports.save_file_dialog = save_file_dialog
module.exports.export_event = export_event
module.exports.buildEventFile = buildEventFile

function test(){

}

// Janela que fez o pedido. Responder à "janela em foco" falhava quando nenhuma
// estava em foco (por exemplo, se o usuário trocou de programa enquanto a
// janela de arquivo estava aberta): getFocusedWindow() devolve null.
function requestWindow(event) {
  if (event && event.sender) {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) return win;
  }
  return BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows().find(w => w.isVisible()) || null;
}

function notify(event, channel, payload) {
  const win = requestWindow(event);
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function dialogArgs(event, options) {
  const win = requestWindow(event);
  return win ? [win, options] : [options];
}

async function open_file_dialog(event,data) {
  let open_request = await dialog.showOpenDialog(...dialogArgs(event, {
    filters: [{ name: "Arquivo do XadrezSuíço Emparceirador", extensions: ["xadrezsuico-json"] }],
    properties: ['openFile']
  }));

  if (!open_request.canceled) {

    await import_event(event, open_request.filePaths[0],data);
  }

}
// Falha na importação: avisa a tela (antes o erro só ia para o console e o
// usuário ficava sem resposta).
function importFailed(e, message) {
  notify(e, "controllers.events.import.error", { message: message });
  return { ok: 0, error: 1, message: message };
}

// Confere o resultado de cada gravação da importação. Uma falha desfaz tudo
// (a importação roda numa transação): antes, jogadores, categorias ou partidas
// que falhavam eram ignorados e o evento ficava importado pela metade.
function mustImport(result, what) {
  if (!result || result.ok !== 1) {
    throw new Error("não foi possível importar ".concat(what).concat((result && result.message) ? " (".concat(result.message).concat(")") : ""));
  }
  return result;
}

async function import_event(e, file_path, data) {
  let data_request = data || {};
  if (!file_path && data_request.file_path) file_path = data_request.file_path;
  if (!file_path) return { ok: 0, error: 1, message: "Nenhum arquivo informado." };

  let file_obj;
  try {
    file_obj = JSON.parse(await fs.promises.readFile(file_path, 'utf8'));
  } catch (error) {
    console.error(error);
    return importFailed(e, "Não foi possível ler o arquivo. Ele pode estar corrompido ou incompleto, ou não ser um arquivo do XadrezSuíço Emparceirador. Nada foi importado. (".concat(error.message).concat(")"));
  }
  if (!file_obj || !file_obj.event || !file_obj.event.uuid || !Array.isArray(file_obj.event.tournaments)) {
    return importFailed(e, "O arquivo não é um evento do XadrezSuíço Emparceirador. Nada foi importado.");
  }

  let hash = getHash(JSON.stringify(file_obj.event));
  if (hash !== file_obj.hash && !data_request.is_hash_confirmed) {
    let data_confirmed = data_request;
    data_confirmed.is_hash_confirmed = true;
    notify(e, "controllers.events.import.confirm",
      {
        file_path: file_path,
        message: "O arquivo parece ter sido alterado. Deseja importá-lo mesmo assim?",
        confirmed: data_confirmed
      });
    return { ok: 1, error: 0, needs_confirmation: 1 };
  }

  let event_request = await EventsController.get(null, file_obj.event.uuid);
  if (event_request && event_request.ok === 1 && !data_request.is_replace_confirmed) {
    let data_confirmed = data_request;
    data_confirmed.is_replace_confirmed = true;
    notify(e, "controllers.events.import.confirm",
      {
        file_path: file_path,
        message: "O evento parece já estar cadastrado no sistema. Deseja sobreescrever os dados do arquivo no XadrezSuíço Emparceirador?",
        confirmed: data_confirmed
      });
    return { ok: 1, error: 0, needs_confirmation: 1 };
  }

  let import_result;
  try {
    // Substituição e importação numa só transação: se a importação falhar,
    // nada é gravado e o evento antigo continua no banco como estava.
    import_result = await withTransaction(async () => {
      if (event_request && event_request.ok === 1) {
        mustImport(await EventsController.remove(null, file_obj.event.uuid), "o evento (ao substituir o antigo)");
      }

      let ids = await checkIds(file_obj.event);

      let file_event_obj = file_obj.event;

      file_event_obj.uuid = ids[file_event_obj.uuid];
      // Cópia automática (pasta de backups): o evento restaurado volta a
      // ser gravado no local original, não na própria cópia.
      file_event_obj.file_path = (file_obj.restore_file_path) ? file_obj.restore_file_path : file_path;

      mustImport(await EventsController.import(null, file_event_obj, true), "o evento");
      for (let tournament_obj of file_event_obj.tournaments) {
        let tournament_name = "o torneio \"".concat(String(tournament_obj.name)).concat("\"");
        tournament_obj.uuid = ids[tournament_obj.uuid];
        mustImport(await TournamentsController.import(null, file_event_obj.uuid, tournament_obj, true), tournament_name);

        for (let category_obj of (tournament_obj.categories || [])) {
          category_obj.uuid = ids[category_obj.uuid];
          mustImport(await CategoriesController.import(null, tournament_obj.uuid, category_obj, true), "a categoria \"".concat(String(category_obj.name)).concat("\""));
        }

        for (let player_obj of (tournament_obj.players || [])) {
          player_obj.uuid = ids[player_obj.uuid];
          player_obj.category_uuid = ids[player_obj.category_uuid];
          mustImport(await PlayersController.import(null, tournament_obj.uuid, player_obj, true), "o jogador \"".concat(String(player_obj.name)).concat("\""));
        }

        for (let round_obj of (tournament_obj.rounds || [])) {
          round_obj.uuid = ids[round_obj.uuid];
          mustImport(await RoundsController.import(null, tournament_obj.uuid, round_obj), "a rodada ".concat(String(round_obj.number)).concat(" de ").concat(tournament_name));
          for (let pairing_obj of (round_obj.pairings || [])) {
            pairing_obj.uuid = ids[pairing_obj.uuid];
            pairing_obj.player_a_uuid = ids[pairing_obj.player_a_uuid];
            pairing_obj.player_b_uuid = (pairing_obj.player_b_uuid) ? ids[pairing_obj.player_b_uuid] : null;
            mustImport(await PairingsController.import(null, round_obj.uuid, pairing_obj), "a mesa ".concat(String(pairing_obj.number)).concat(" da rodada ").concat(String(round_obj.number)).concat(" de ").concat(tournament_name));
          }
        }

        let first_round = await RoundsController.getByNumber(null, tournament_obj.uuid, 1);
        if (first_round && first_round.ok === 1) {
          mustImport(await RoundsController.updateStandings(null, first_round.round.uuid), "a classificação de ".concat(tournament_name));
        }
      }

      return { ok: 1, error: 0, uuid: file_event_obj.uuid };
    });
  } catch (error) {
    console.error(error);
    return importFailed(e, "A importação falhou: ".concat(error.message).concat(". Nada foi importado."));
  }

  if (import_result && import_result.ok === 1) {
    notify(e, "controllers.events.imported", { uuid: import_result.uuid });
    return import_result;
  }
  return importFailed(e, "A importação falhou".concat((import_result && import_result.message) ? ": ".concat(import_result.message) : "").concat(". Nada foi importado."));
}

// Exportações em andamento, por evento. O arquivo é regravado a cada alteração,
// sem await de quem pede. Antes, duas exportações podiam se sobrepor: o arquivo
// ficava misturado ou com uma versão antiga por último. Agora há no máximo uma
// por evento; pedidos que chegam durante ela geram uma única exportação a mais,
// que lê o banco depois e portanto grava o estado mais recente.
const exporting = new Map();

async function export_event(event_uuid){
  // Dentro de uma transação, exporta só depois do commit (ver db/transaction.js).
  if (afterCommit("export:".concat(event_uuid), () => export_event(event_uuid))) return;
  let state = exporting.get(event_uuid);
  if (state) {
    state.again = true;
    return state.promise;
  }
  state = { again: true, promise: null };
  exporting.set(event_uuid, state);
  state.promise = (async () => {
    try {
      while (state.again) {
        state.again = false;
        try {
          await exportEventNow(event_uuid);
          exportSucceeded(event_uuid);
        } catch (error) {
          console.error(error);
          exportFailed(event_uuid, error);
        }
      }
    } finally {
      exporting.delete(event_uuid);
    }
  })();
  return state.promise;
}

// Falhas ao gravar o arquivo do evento (pen drive removido, pasta sem
// permissão, disco cheio). Antes só iam para o console: o árbitro achava que o
// arquivo estava atualizado. O banco do programa continua com os dados; o aviso
// aparece na 1ª falha, repete no máximo a cada 5 minutos enquanto continuar
// falhando, e some com um aviso de "voltou a gravar".
const EXPORT_FAILURE_REPEAT_MS = 5 * 60 * 1000;
const export_failures = new Map();

// Devolve quantas janelas receberam o aviso.
function notifyVisibleWindows(channel, payload) {
  let sent = 0;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && win.isVisible()) {
      win.webContents.send(channel, payload);
      sent++;
    }
  }
  return sent;
}

async function exportFailed(event_uuid, error) {
  const now = Date.now();
  const last = export_failures.get(event_uuid);
  if (last && last.notified_at !== null && now - last.notified_at < EXPORT_FAILURE_REPEAT_MS) return;
  // Falha registrada; o aviso só conta como dado se chegou a alguma janela.
  export_failures.set(event_uuid, { notified_at: null });
  let file_path = null;
  try {
    const event_request = await EventsController.get(null, event_uuid);
    if (event_request && event_request.ok === 1) file_path = event_request.event.file_path;
  } catch (e) { /* só para a mensagem */ }
  const sent = notifyVisibleWindows("controllers.events.export.error", {
    message: "Não foi possível gravar o arquivo do evento"
      .concat((file_path) ? " em \"".concat(file_path).concat("\"") : "")
      .concat(". Os dados continuam salvos no programa, mas o arquivo não está atualizado. Confira se o pen drive ou a pasta ainda estão acessíveis; o programa tenta de novo a cada alteração.")
      .concat((error && error.message) ? " (".concat(error.message).concat(")") : ""),
  });
  if (sent > 0) export_failures.set(event_uuid, { notified_at: now });
}

function exportSucceeded(event_uuid) {
  if (!export_failures.has(event_uuid)) return;
  export_failures.delete(event_uuid);
  notifyVisibleWindows("controllers.events.export.ok", { message: "O arquivo do evento voltou a ser gravado normalmente." });
}

async function exportEventNow(event_uuid) {
  let event_request = await EventsController.get(null, event_uuid);
  if (event_request.ok === 1 && event_request.event.file_path) {
    let file_obj = await buildEventFile(event_uuid);
    if (file_obj) await writeFileAtomic(event_request.event.file_path, JSON.stringify(file_obj));
  }
}

// Conteúdo do arquivo do evento ({ event, hash }), ou null se o evento não existe.
async function buildEventFile(event_uuid){
  let event_request = await EventsController.get(null,event_uuid);
  if(event_request.ok === 1){
    let event = event_request.event;

    {
      let event_to_file = {
        uuid: event.uuid,
        name: event.name,
        date_start: event.date_start,
        date_finish: event.date_finish,
        place: event.place,
        time_control: event.time_control,

        tournaments:[]
      }

      let tournaments_request = await TournamentsController.listFromEvent(null, event.uuid);
      if(tournaments_request.ok === 1){
        for (let tourn of tournaments_request.tournaments) {
          let index = event_to_file.tournaments.length;
          event_to_file.tournaments[index] = await TournamentDTO.convertToFile(tourn);

          let players_request = await PlayersController.listByTournament(null, event_to_file.tournaments[index].uuid);
          if(players_request.ok === 1){
            event_to_file.tournaments[index].players = [];
            for(let ply of players_request.players){
              let index_players = event_to_file.tournaments[index].players.length;

              event_to_file.tournaments[index].players[index_players] = await PlayerDTO.convertToFile(ply);
            }
          }


          let rounds_request = await RoundsController.listByTournament(null, event_to_file.tournaments[index].uuid);
          if (rounds_request.ok === 1) {
            event_to_file.tournaments[index].rounds = [];
            for (let rnd of rounds_request.rounds) {
              let index_rounds = event_to_file.tournaments[index].rounds.length;

              event_to_file.tournaments[index].rounds[index_rounds] = rnd;


              // Só os campos da própria mesa. Antes vinha cada jogador com todo o
              // histórico de classificação (listByRound), e o arquivo, regravado a
              // cada resultado, levava mais de 1 s nas últimas rodadas.
              let pairings = await Pairings.findAll({ where: { roundUuid: rnd.uuid }, order: [["number", "ASC"]] });
              event_to_file.tournaments[index].rounds[index_rounds].pairings = [];
              for (let pair of pairings) {
                let plain = pair.get({ plain: true });
                event_to_file.tournaments[index].rounds[index_rounds].pairings.push(
                  await PairingsDTO.convertToFile({ ...plain, sequence_number: plain.number, round_uuid: plain.roundUuid }));
              }
            }
          }
        }
      }

      let event_string = JSON.stringify(event_to_file);

      return {
        event: event_to_file,
        hash: getHash(event_string)
      };
    }
  }
  return null;
}

async function save_file_dialog(event, renderer_event = null) {
  let save_request = await dialog.showSaveDialog(...dialogArgs(event, {
    filters:[{name:"Arquivo do XadrezSuíço Emparceirador",extensions:["xadrezsuico-json"]}],
    properties: ['createDirectory']
  }));

  if(!save_request.canceled){
    if (renderer_event){
      notify(event, renderer_event, save_request.filePath);
    }
  }
}

async function checkIds(event){
  // return new Promise(async (myResolve, myReject) => {

    let ids = [];

    ids[event.uuid] = event.uuid;

    for(let tournament of event.tournaments){
      let tournament_check = await TournamentsController.get(null,tournament.uuid);
      if (tournament_check.ok === 1) {
        ids[tournament.uuid] = uuid();
      } else {
        ids[tournament.uuid] = tournament.uuid;
      }

      for (let category of (tournament.categories || [])) {
        let category_check = await CategoriesController.get(null, category.uuid)
        if (category_check.ok === 1) {
          ids[category.uuid] = uuid();
        } else {
          ids[category.uuid] = category.uuid;
        }
      }

      for (let player of (tournament.players || [])) {
        let player_check = await PlayersController.get(null, player.uuid)
        if (player_check.ok === 1) {
          ids[player.uuid] = uuid();
        } else {
          ids[player.uuid] = player.uuid;
        }
      }

      for (let round of (tournament.rounds || [])) {
        let round_check = await RoundsController.get(null, round.uuid)
        if (round_check.ok === 1) {
          ids[round.uuid] = uuid();
        } else {
          ids[round.uuid] = round.uuid;
        }


        for (let pairing of (round.pairings || [])) {
          let pairing_check = await PairingsController.get(null, pairing.uuid)
          if (pairing_check.ok === 1) {
            ids[pairing.uuid] = uuid();
          } else {
            ids[pairing.uuid] = pairing.uuid;
          }
        }
      }

    }

    return ids;
  //   myResolve(ids);
  // });
}


function getHash(string){
  return crypto.createHash('sha256').update(string).digest('hex')
}
