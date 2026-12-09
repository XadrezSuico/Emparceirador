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
async function import_event(e, file_path, data) {
  try {
    let data_request = {};
    if (data) {
      data_request = data;
    }
    if (!file_path) {
      if (data_request) {
        if (data_request.file_path) {
          file_path = data_request.file_path;
        }
      }
    }
    if(file_path){
      fs.readFile(file_path, 'utf8', async (err, data) => {
        if (err) {
          return console.error(err);
        }
        let file_obj = JSON.parse(data);

        let hash = getHash(JSON.stringify(file_obj.event));

        if (hash === file_obj.hash || !(hash === file_obj.hash) && data_request.is_hash_confirmed) {


          let event_request = await EventsController.get(null,file_obj.event.uuid);
          if (event_request.ok === 0 || (event_request.ok === 1 && data_request.is_replace_confirmed)){
            // Substituição e importação numa só transação: se a importação
            // falhar, o evento antigo continua no banco como estava.
            let import_result = await withTransaction(async () => {
              if(event_request.ok === 1){
                await EventsController.remove(null,file_obj.event.uuid);
              }


              let ids = await checkIds(file_obj.event);

              let file_event_obj = file_obj.event;

              file_event_obj.uuid = ids[file_event_obj.uuid];
              // Cópia automática (pasta de backups): o evento restaurado volta a
              // ser gravado no local original, não na própria cópia.
              file_event_obj.file_path = (file_obj.restore_file_path) ? file_obj.restore_file_path : file_path;

              let new_event_request = await EventsController.import(null, file_event_obj, true);
              if (new_event_request.ok !== 1) return new_event_request;
              for(let tournament_obj of file_event_obj.tournaments){
                tournament_obj.uuid = ids[tournament_obj.uuid];

                let new_tournament_request = await TournamentsController.import(null, file_event_obj.uuid, tournament_obj, true);
                if (new_tournament_request.ok === 1) {
                  for(let category_obj of tournament_obj.categories){
                    category_obj.uuid = ids[category_obj.uuid];
                    let new_category_request = await CategoriesController.import(null, tournament_obj.uuid, category_obj, true);
                  }

                  for(let player_obj of tournament_obj.players){
                    player_obj.uuid = ids[player_obj.uuid];
                    player_obj.category_uuid = ids[player_obj.category_uuid];
                    let new_player_request = await PlayersController.import(null, tournament_obj.uuid, player_obj, true);
                  }

                  for (let round_obj of tournament_obj.rounds) {
                    round_obj.uuid = ids[round_obj.uuid];
                    let new_round_request = await RoundsController.import(null, tournament_obj.uuid, round_obj);
                    if(new_round_request.ok === 1){
                      for (let pairing_obj of round_obj.pairings) {
                        pairing_obj.uuid = ids[pairing_obj.uuid];
                        pairing_obj.player_a_uuid = ids[pairing_obj.player_a_uuid];
                        pairing_obj.player_b_uuid = (pairing_obj.player_b_uuid) ? ids[pairing_obj.player_b_uuid] : null;
                        let new_pairing_request = await PairingsController.import(null, round_obj.uuid, pairing_obj);
                        // if(pairing_obj.have_result){
                        //   let update_pairing_request = await PairingsController.update(null, pairing_obj, true);
                        // }
                      }
                    }
                  }

                  let first_round = await RoundsController.getByNumber(null, tournament_obj.uuid, 1);
                  if (first_round && first_round.ok === 1) {
                    let update_standings_request = await RoundsController.updateStandings(null,first_round.round.uuid);
                  }
                }
              }

              return { ok: 1, error: 0, uuid: file_event_obj.uuid };
            });

            if (import_result.ok === 1){
              notify(e, "controllers.events.imported", { uuid: import_result.uuid });
            }
          }else{
            let data_confirmed = data_request;
            data_confirmed.is_replace_confirmed = true;


            notify(e, "controllers.events.import.confirm",
                {
                  file_path: file_path,
                  message: "O evento parece já estar cadastrado no sistema. Deseja sobreescrever os dados do arquivo no XadrezSuíço Emparceirador?",
                  confirmed: data_confirmed
                });
          }

        }else{

          let data_confirmed = data_request;
          data_confirmed.is_hash_confirmed = true;

          notify(e, "controllers.events.import.confirm",
              {
                file_path: file_path,
                message: "O arquivo parece ter sido alterado. Deseja importá-lo mesmo assim?",
                confirmed: data_confirmed
              });

        }
      });
    }
  } catch (error) {
    return console.error(error);
  }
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
        } catch (error) {
          console.error(error);
        }
      }
    } finally {
      exporting.delete(event_uuid);
    }
  })();
  return state.promise;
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

      for (let category of tournament.categories) {
        let category_check = await CategoriesController.get(null, category.uuid)
        if (category_check.ok === 1) {
          ids[category.uuid] = uuid();
        } else {
          ids[category.uuid] = category.uuid;
        }
      }

      for (let player of tournament.players) {
        let player_check = await PlayersController.get(null, player.uuid)
        if (player_check.ok === 1) {
          ids[player.uuid] = uuid();
        } else {
          ids[player.uuid] = player.uuid;
        }
      }

      for (let round of tournament.rounds) {
        let round_check = await RoundsController.get(null, round.uuid)
        if (round_check.ok === 1) {
          ids[round.uuid] = uuid();
        } else {
          ids[round.uuid] = round.uuid;
        }


        for (let pairing of round.pairings) {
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
