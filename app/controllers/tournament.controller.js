const database = require('../db/db');
const Tournaments = require('../models/tournament.model');
const Categories = require('../models/category.model');
const Events = require('../models/event.model');
const Rounds = require('../models/round.basic.model');

const { ipcMain } = require('electron');
const { afterCommit, withTransaction } = require('../db/transaction');
const Pairings = require('../models/pairing.basic.model');
const { Op } = require('sequelize');
const { uuid } = require('uuidv4');

const PairingsController = require('./pairing.controller');
const CategoriesController = require('./category.controller');

const dateHelper = require("../helpers/date.helper");
const orderingHelper = require("../helpers/ordering.helper");

const TournamentDTO = require("../dto/tournament.dto");

module.exports.setEvents = (ipcMain) => {
  database.sync();

  ipcMain.handle('controller.tournaments.listAll', listAll)
  ipcMain.handle('controller.tournaments.listFromEvent', listFromEvent)
  ipcMain.handle('controller.tournaments.create', create)
  ipcMain.handle('controller.tournaments.get', get)
  ipcMain.handle('controller.tournaments.update', update)

  ipcMain.addListener("controller.tournaments.need_export", need_export);
}



module.exports.listAll = listAll;
module.exports.listFromEvent = listFromEvent;
module.exports.create = create;
module.exports.import = Import;
module.exports.get = get;
module.exports.update = update;
module.exports.getPlayerPoints = getPlayerPoints;
module.exports.remove = remove;

// Pontos da vitória por W.O.: 0, 0,5 ou 1 (padrão 1, também para arquivos antigos).
function normalizeForfeitWinPoints(value) {
  let points = Number(value);
  return ([0, 0.5, 1].includes(points) && value !== null && value !== undefined && value !== '') ? points : 1;
}

// Pontos do bye do emparceiramento (suíço). FIDE C.04.1 art. 3: vale uma
// vitória, salvo regulamento em contrário. Aceita 1, 0,5 ou 0; padrão 1.
function normalizeByePoints(value) {
  return normalizeForfeitWinPoints(value);
}

async function need_export(tournament_uuid) {
  // Dentro de uma transação, exporta só depois do commit (ver db/transaction.js).
  if (afterCommit("tournament:".concat(tournament_uuid), () => need_export(tournament_uuid))) return;
  let tournament_request = await get(null, tournament_uuid);
  if (tournament_request.ok === 1) {
    ipcMain.emit("controller.events.need_export", tournament_request.tournament.event_uuid);
  }
}



// Número de rodadas: inteiro a partir de 1. O limite pelo número de jogadores é
// conferido ao emparceirar (helpers/swiss-rules), pois ainda podem entrar jogadores.
function roundsNumberError(value, tournament_type) {
  // No Schüring o número de rodadas sai da quantidade de jogadores (campo oculto na tela).
  if (tournament_type !== "SWISS") return null;
  let number = Number(value);
  if (!Number.isInteger(number) || number < 1) return "O número de rodadas deve ser um número inteiro a partir de 1.";
  return null;
}

async function create(event, event_uuid, tournament, is_import = false){
  let rounds_error = (is_import) ? null : roundsNumberError(tournament.rounds_number, tournament.tournament_type);
  if (rounds_error) return { ok: 0, error: 1, message: rounds_error };
  try {
      let resultadoCreate = await Tournaments.create({
        name: tournament.name,
        tournament_type: tournament.tournament_type,
        rounds_number: tournament.rounds_number,
        table_start_number: (tournament.table_start_number) ? tournament.table_start_number : 1,
        eventUuid: event_uuid,
        // Suíço novo já nasce com a ordem inicial da FIDE (o árbitro pode mudar).
        ordering_sequence: orderingHelper.orderingFor(tournament),
        tiebreaks: (tournament.tiebreaks) ? tournament.tiebreaks : [],
        forfeit_win_points: normalizeForfeitWinPoints(tournament.forfeit_win_points),
        bye_points: normalizeByePoints(tournament.bye_points),
        fide_color_exception: tournament.fide_color_exception === true,
        initial_color: TournamentDTO.initialColor(tournament.initial_color),
        requested_bye_points: TournamentDTO.byePointsOr(tournament.requested_bye_points, 0.5),
        requested_bye_max: TournamentDTO.nonNegativeInt(tournament.requested_bye_max),
        requested_bye_last_rounds: TournamentDTO.nonNegativeInt(tournament.requested_bye_last_rounds),
        general_prizes: TournamentDTO.nonNegativeInt(tournament.general_prizes),
        prize_policy: TournamentDTO.prizePolicy(tournament.prize_policy),
        acceleration: TournamentDTO.acceleration(tournament.acceleration),
        double_round_robin: tournament.double_round_robin === true,
        names_surname_first: tournament.names_surname_first === true,
      })

      // A categoria é obrigatória para o jogador: todo torneio nasce com "Absoluto".
      await CategoriesController.ensureDefaultCategory(null, resultadoCreate.uuid);

      need_export(resultadoCreate.uuid);

      return {ok:1,error:0,data:{uuid:resultadoCreate.uuid}};
    } catch (error) {
        console.error(error);
    }
}


async function Import(event, event_uuid, tournament, is_import = false) {
  try {
    let resultadoCreate = await Tournaments.create({
      uuid: (tournament.uuid) ? tournament.uuid : uuid(),
      name: tournament.name,
      tournament_type: tournament.tournament_type,
      rounds_number: tournament.rounds_number,
      table_start_number: (tournament.table_start_number) ? tournament.table_start_number : 1,
      eventUuid: event_uuid,
      ordering_sequence: (tournament.ordering_sequence) ? tournament.ordering_sequence : [],
      tiebreaks: (tournament.tiebreaks) ? tournament.tiebreaks : [],
      forfeit_win_points: normalizeForfeitWinPoints(tournament.forfeit_win_points),
      bye_points: normalizeByePoints(tournament.bye_points),
      fide_color_exception: tournament.fide_color_exception === true,
      initial_color: TournamentDTO.initialColor(tournament.initial_color),
      // Arquivo antigo (sem o campo): 0, como os torneios antigos na migração.
      requested_bye_points: TournamentDTO.byePointsOr(tournament.requested_bye_points, 0),
      requested_bye_max: TournamentDTO.nonNegativeInt(tournament.requested_bye_max),
      requested_bye_last_rounds: TournamentDTO.nonNegativeInt(tournament.requested_bye_last_rounds),
      general_prizes: TournamentDTO.nonNegativeInt(tournament.general_prizes),
      prize_policy: TournamentDTO.prizePolicy(tournament.prize_policy),
      acceleration: TournamentDTO.acceleration(tournament.acceleration),
      acceleration_ga_size: TournamentDTO.nonNegativeInt(tournament.acceleration_ga_size),
      acceleration_rounds: TournamentDTO.nonNegativeInt(tournament.acceleration_rounds),
      double_round_robin: tournament.double_round_robin === true,
      names_surname_first: tournament.names_surname_first === true,
    })


    return { ok: 1, error: 0, data: { uuid: resultadoCreate.uuid } };
  } catch (error) {
    console.error(error);
  }
}

async function listAll() {
  try {
    let tournaments = await Tournaments.findAll();
    let tournaments_return = [];
    let i = 0;
    for(let tournament of tournaments){
      let tournament_return = {
        uuid: tournament.uuid,
        name: tournament.name,
        tournament_type: tournament.tournament_type,
        rounds_number: tournament.rounds_number,
        table_start_number: tournament.table_start_number,
        ordering_sequence: tournament.ordering_sequence,
        tiebreaks: (tournament.tiebreaks) ? tournament.tiebreaks : [],
      };

      tournaments_return[i++] = tournament_return;
    }
    return {ok:1,error:0,tournaments:tournaments_return};
  } catch (error) {
      console.error(error);
  }
}

async function listFromEvent(event,event_uuid) {
  try {
    let tournaments = await Tournaments.findAll({
      where: {
        eventUuid: event_uuid
      },
      include: [
        {
          model: Categories,
          as: "categories"
        },
        {
          model: Events,
          as: "event"
        },
      ]
    });
    return { ok: 1, error: 0, tournaments: await TournamentDTO.convertToExportList(tournaments)};
  } catch (error) {
      console.error(error);
  }
}


async function get(e,uuid) {
  try {
    let tournament = await Tournaments.findOne({
      where:{
        uuid:uuid
      },
      include: [{
          model: Categories,
          as: "categories"
        },
        {
          model: Events,
          as: "event"
        }
      ]
    });

    if(tournament){
      return { ok: 1, error: 0, tournament: await TournamentDTO.convertToExport(tournament) };
    }
    return { ok: 0, error: 1, message: "Torneio não encontrado" };
  } catch (error) {
      console.error(error);
  }
  return { ok: 0, error: 1, message: "Torneio não encontrado" };
}


async function update(e,uuid,tournament){
  let rounds_error = roundsNumberError(tournament.rounds_number, tournament.tournament_type);
  if (rounds_error) return { ok: 0, error: 1, message: rounds_error };
  try {
    return await withTransaction(() => updateSteps(uuid, tournament));
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível salvar o torneio." };
  }
}

async function updateSteps(uuid, tournament){
  let current = await Tournaments.findByPk(uuid);
  if (!current) return { ok: 0, error: 1, message: "Torneio não encontrado." };

  let paired_rounds = await Rounds.count({ where: { tournamentUuid: uuid } });
  // O tipo define como as rodadas foram geradas: não muda depois do emparceiramento
  // (a tela já bloqueava; agora o backend também).
  if (paired_rounds > 0 && tournament.tournament_type !== current.tournament_type) {
    return { ok: 0, error: 1, message: "O torneio já foi emparceirado: o tipo de torneio não pode mais ser alterado." };
  }
  if (tournament.tournament_type === "SWISS" && Number(tournament.rounds_number) < paired_rounds) {
    return { ok: 0, error: 1, message: "O torneio já tem ".concat(String(paired_rounds)).concat(" rodadas emparceiradas: o número de rodadas não pode ser menor que isso.") };
  }

  let forfeit_win_points = normalizeForfeitWinPoints(tournament.forfeit_win_points);
  let bye_points = normalizeByePoints(tournament.bye_points);

  // Cor inicial, aceleração e turno e returno definem o emparceiramento desde a
  // 1ª rodada (a cor inicial já foi sorteada/usada): depois dela não mudam.
  let pairing_setup = (paired_rounds > 0) ? current : tournament;

  await Tournaments.update({
    name: tournament.name,
    tournament_type: tournament.tournament_type,
    rounds_number: tournament.rounds_number,
    table_start_number: (tournament.table_start_number) ? tournament.table_start_number : 1,
    ordering_sequence: tournament.ordering_sequence,
    tiebreaks: (tournament.tiebreaks) ? tournament.tiebreaks : [],
    forfeit_win_points: forfeit_win_points,
    bye_points: bye_points,
    fide_color_exception: tournament.fide_color_exception === true,
    initial_color: TournamentDTO.initialColor(pairing_setup.initial_color),
    requested_bye_points: TournamentDTO.byePointsOr(tournament.requested_bye_points, 0.5),
    requested_bye_max: TournamentDTO.nonNegativeInt(tournament.requested_bye_max),
    requested_bye_last_rounds: TournamentDTO.nonNegativeInt(tournament.requested_bye_last_rounds),
    general_prizes: TournamentDTO.nonNegativeInt(tournament.general_prizes),
    prize_policy: TournamentDTO.prizePolicy(tournament.prize_policy),
    acceleration: TournamentDTO.acceleration(pairing_setup.acceleration),
    double_round_robin: pairing_setup.double_round_robin === true,
    names_surname_first: tournament.names_surname_first === true,
  },{
    where:{
      uuid:uuid
    }
  });

  // Pontos do bye e do W.O. alterados com o torneio em andamento: valem também
  // para as rodadas já jogadas (antes só valiam dali em diante e o mesmo
  // torneio ficava com byes de valores diferentes).
  let changed = [];
  if (paired_rounds > 0) {
    let round_uuids = (await Rounds.findAll({ where: { tournamentUuid: uuid }, attributes: ['uuid'] })).map(r => r.uuid);
    if (Number(current.bye_points) !== bye_points) {
      let [count] = await Pairings.update({ player_a_result: bye_points }, { where: { roundUuid: { [Op.in]: round_uuids }, bye_type: "PAB" } });
      if (count > 0) changed.push("bye");
    }
    if (Number(current.forfeit_win_points) !== forfeit_win_points) {
      let [count_a] = await Pairings.update({ player_a_result: forfeit_win_points }, { where: { roundUuid: { [Op.in]: round_uuids }, have_result: true, player_b_wo: true, player_a_wo: { [Op.not]: true } } });
      let [count_b] = await Pairings.update({ player_b_result: forfeit_win_points }, { where: { roundUuid: { [Op.in]: round_uuids }, have_result: true, player_a_wo: true, player_b_wo: { [Op.not]: true } } });
      if (count_a + count_b > 0) changed.push("W.O.");
    }
    if (changed.length > 0) {
      // Classificação recalculada desde a 1ª rodada (require aqui: os controllers se referenciam).
      let RoundsController = require('./round.controller');
      let first_round = await RoundsController.getByNumber(null, uuid, 1);
      if (first_round && first_round.ok === 1) {
        let standings = await RoundsController.updateStandings(null, first_round.round.uuid);
        if (!standings || standings.ok !== 1) {
          return { ok: 0, error: 1, message: "Não foi possível recalcular a classificação; o torneio não foi alterado." };
        }
      }
    }
  }

  need_export(uuid);
  return {
    ok: 1, error: 0,
    info: (changed.length > 0) ? "Os novos pontos de ".concat(changed.join(" e ")).concat(" foram aplicados também às rodadas já jogadas, e a classificação foi recalculada.") : null,
  };
}


async function getPlayerPoints(e,uuid,player_uuid) {
  try {
    let tournament = await Tournaments.findByPk(uuid);
    if(tournament){
      let player_pairings_request = await PairingsController.listPlayerPairings(null,uuid,player_uuid);

      if(player_pairings_request.ok === 1){
        return {ok:1,error:0,points:player_pairings_request.points};
      }
    }
  } catch (error) {
      console.error(error);
  }
  return {ok:0,error:1,message:"Erro desconhecido"}
}


async function remove(e, uuid) {
  try {
    let event = await Tournaments.findByPk(uuid);

    if (event) {
      await Tournaments.destroy({where:{uuid:uuid}});
      return { ok: 1, error: 0 };
    } else {
      return { ok: 0, error: 1, message: "Torneio não encontrado" };
    }

  } catch (error) {
    console.error(error);
  }
}

function getDefaultOrdering(){
  [
    "FIDE_RATING",
    "NATIONAL_RATING",
    "XADREZSUICO_RATING",
    "INTERNAL_RATING",
    "BORNDATE",
    "ALPHABETICAL"
  ]
}
