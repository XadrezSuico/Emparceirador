const database = require('../db/db');

const tiebreakHelper = require("../helpers/tiebreak.helper")

const unplayedRounds = require("../helpers/unplayed-rounds.helper")

const PairingsController = require("../controllers/pairing.controller")
const StandingsController = require("../controllers/standing.controller")


module.exports.setEvents = (ipcMain) => {
  ipcMain.handle('controller.tiebreaks.get', get)
  ipcMain.handle('controller.tiebreaks.getSwiss', getSwiss)
  ipcMain.handle('controller.tiebreaks.getFromList', getFromList)
};

module.exports.generateTiebreaks = generateTiebreaks;
module.exports.createContext = createContext;

function get() {
  let tiebreaks = tiebreakHelper.tiebreaks();

  return { ok: 1, error: 0, tiebreaks: tiebreaks }
}

function getSwiss() {
  let tiebreaks = tiebreakHelper.tiebreaks();

  let swiss_tiebreaks = [];

  for (let tiebreak of tiebreaks) {
    if (tiebreak.is_swiss) {
      swiss_tiebreaks.push(tiebreak);
    }
  }

  return { ok: 1, error: 0, tiebreaks: swiss_tiebreaks }
}

async function getFromList(e,tiebreaks) {
  let return_tiebreaks = [];

  for (let tiebreak of tiebreaks) {
    for (let tiebreak_item of tiebreakHelper.tiebreaks()){
      if(tiebreak_item.id === tiebreak){
        return_tiebreaks[return_tiebreaks.length] = tiebreak_item;
      }
    }
  }
  return { ok: 1, error: 0, tiebreaks: return_tiebreaks }
}


// Prepara os dados de desempate de uma rodada (uma consulta ao banco só).
// standings: classificação da rodada (com player.uuid e points).
async function createContext(tournament, round, standings) {
  let pairings_request = await PairingsController.listForTiebreaks(tournament.uuid, round.number);
  if (!pairings_request || pairings_request.ok !== 1) {
    throw new Error((pairings_request && pairings_request.message) ? pairings_request.message : "Não foi possível carregar os emparceiramentos.");
  }
  let player_uuids = standings.map((standing) => standing.player.uuid);
  // Suíço: rodadas não jogadas pelo art. 16 do C.07 (FIDE 2026). Sistemas com
  // emparceiramento pré-determinado (Schüring): art. 15.2.
  let swiss = tournament.tournament_type !== "SCHURING";
  let context = unplayedRounds.createContext(pairings_request.pairings, player_uuids, round.number, { swiss: swiss });
  context.standings = standings;
  // Rating para a média dos adversários: FIDE, Nacional, XadrezSuíço, Interno.
  context.ratings = new Map(standings.map((standing) => [standing.player.uuid, playerRating(standing.player)]));
  return context;
}

function playerRating(player) {
  for (let rating of [player.fide_rating, player.nat_rating, player.xz_rating, player.int_rating]) {
    let value = Number(rating);
    if (Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return 0;
}

async function generateTiebreaks(standing, context = null){
  if (!standing) {
    return [];
  }
  if (!context) {
    let standings = await StandingsController.listFromRound(null, standing.tournament.uuid, standing.round.uuid);
    context = await createContext(standing.tournament, standing.round, (standings && standings.ok === 1) ? standings.standings : [standing]);
  }

  let uuid = standing.player.uuid;
  let player_tiebreaks = [];
  let order = 0;
  for (let tiebreak of standing.tournament.tiebreaks){
    let value = null;
    switch (tiebreak) {
      case "XZT_001":
        // Confronto direto
        value = generateTiebreakDirectEncounter(standing, context);
        break;
      case "XZT_002":
        // Buchholz total
        value = unplayedRounds.buchholz(context, uuid);
        break;
      case "XZT_003":
        // Buchholz sem o melhor resultado
        value = unplayedRounds.buchholz(context, uuid, 0, 1);
        break;
      case "XZT_004":
        // Buchholz sem o pior resultado (corte 1)
        value = unplayedRounds.buchholz(context, uuid, 1, 0);
        break;
      case "XZT_005":
        // Buchholz mediano (sem o melhor e o pior)
        value = unplayedRounds.buchholz(context, uuid, 1, 1);
        break;
      case "XZT_006":
        // Sonneborn-Berger
        value = unplayedRounds.sonnebornBerger(context, uuid);
        break;
      case "XZT_007":
        // Sistema Arranz
        value = unplayedRounds.arranz(context, uuid);
        break;
      case "XZT_008":
        value = unplayedRounds.wins(context, uuid);
        break;
      case "XZT_009":
        value = unplayedRounds.gamesWon(context, uuid);
        break;
      case "XZT_010":
        value = unplayedRounds.blackGames(context, uuid);
        break;
      case "XZT_011":
        value = unplayedRounds.blackWins(context, uuid);
        break;
      case "XZT_012":
        value = unplayedRounds.progressive(context, uuid);
        break;
      case "XZT_013":
        value = unplayedRounds.averageRatingOfOpponents(context, uuid, context.ratings);
        break;
    }

    let player_tiebreak = tiebreakHelper.defaultTiebreakObject();
    if (value !== null) {
      player_tiebreak.order = order
      player_tiebreak.id = tiebreak
      player_tiebreak.value_order = unplayedRounds.round(value)
      player_tiebreak.value = String(player_tiebreak.value_order)
    }
    player_tiebreaks[order++] = player_tiebreak;
  }

  return player_tiebreaks;
}

// Confronto direto entre os jogadores com a mesma pontuação na rodada. Partidas
// por W.O. não contam (FIDE C.07 art. 6.1.1). Se algum dos empatados não jogou
// contra o jogador, o critério não se aplica (0).
function generateTiebreakDirectEncounter(player_standing, context){
  let tied_uuids = context.standings
    .filter((standing) => standing.points === player_standing.points && standing.player.uuid !== player_standing.player.uuid)
    .map((standing) => standing.player.uuid);
  return unplayedRounds.directEncounter(context, player_standing.player.uuid, tied_uuids);
}

