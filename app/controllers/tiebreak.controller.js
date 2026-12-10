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
  let context = unplayedRounds.createContext(pairings_request.pairings, player_uuids, round.number, {
    swiss: swiss,
    total_rounds: (swiss) ? Number(tournament.rounds_number) || round.number : round.number,
  });
  context.standings = standings;
  context.tiebreaks = tournament.tiebreaks || [];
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
    let display = null;
    if (tiebreak === "XZT_001") {
      // Confronto direto: ordena pela posição no grupo de empatados e exibe os
      // pontos na classificação separada entre eles.
      let de = directEncounter(context).get(uuid) || { points: 0, key: 0 };
      value = de.key;
      display = unplayedRounds.round(de.points);
    } else {
      value = tiebreakValue(tiebreak, uuid, context);
    }

    let player_tiebreak = tiebreakHelper.defaultTiebreakObject();
    if (value !== null) {
      player_tiebreak.order = order
      player_tiebreak.id = tiebreak
      player_tiebreak.value_order = unplayedRounds.round(value)
      player_tiebreak.value = String((display !== null) ? display : player_tiebreak.value_order)
    }
    player_tiebreaks[order++] = player_tiebreak;
  }

  return player_tiebreaks;
}

function tiebreakValue(tiebreak, uuid, context) {
  switch (tiebreak) {
    case "XZT_002": return unplayedRounds.buchholz(context, uuid);             // Buchholz total
    case "XZT_003": return unplayedRounds.buchholz(context, uuid, 0, 1);       // sem o melhor resultado
    case "XZT_004": return unplayedRounds.buchholz(context, uuid, 1, 0);       // sem o pior (corte 1)
    case "XZT_005": return unplayedRounds.buchholz(context, uuid, 1, 1);       // mediano
    case "XZT_006": return unplayedRounds.sonnebornBerger(context, uuid);
    case "XZT_007": return unplayedRounds.arranz(context, uuid);
    case "XZT_008": return unplayedRounds.wins(context, uuid);
    case "XZT_009": return unplayedRounds.gamesWon(context, uuid);
    case "XZT_010": return unplayedRounds.blackGames(context, uuid);
    case "XZT_011": return unplayedRounds.blackWins(context, uuid);
    case "XZT_012": return unplayedRounds.progressive(context, uuid);
    case "XZT_013": return unplayedRounds.averageRatingOfOpponents(context, uuid, context.ratings);
    default: return null;
  }
}

// Confronto direto (FIDE C.07, art. 6), calculado uma vez por rodada. Os
// empatados são os jogadores com a mesma pontuação e os mesmos valores nos
// critérios que vêm antes dele na ordem do torneio.
function directEncounter(context) {
  if (context.direct_encounter) return context.direct_encounter;
  let before = [];
  for (let tiebreak of (context.tiebreaks || [])) {
    if (tiebreak === "XZT_001") break;
    before.push(tiebreak);
  }
  let groups = new Map();
  for (let standing of context.standings) {
    let uuid = standing.player.uuid;
    let key = JSON.stringify([Number(standing.points), ...before.map((tiebreak) => {
      let value = tiebreakValue(tiebreak, uuid, context);
      return (value === null) ? null : unplayedRounds.round(value);
    })]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(uuid);
  }
  context.direct_encounter = unplayedRounds.directEncounterRanking(context, [...groups.values()]);
  return context.direct_encounter;
}
