const CategoryDTO = require("./category.dto")
const EventDTO = require("./event.dto")
const RoundDTO = require("./round.dto")

// Pontos da vitória por W.O. e do bye: 1 por padrão (inclusive em arquivos antigos).
function forfeitWinPoints(value) {
  return (value === null || value === undefined || value === '') ? 1 : Number(value);
}

// Cor do nº 1 na 1ª rodada (dados antigos: Brancas).
function initialColor(value) {
  return (["WHITE", "BLACK", "RANDOM"].includes(value)) ? value : "WHITE";
}
module.exports.initialColor = initialColor;

// Pontos de bye: 0, ½ ou 1.
function byePointsOr(value, fallback) {
  const n = Number(value);
  return ([0, 0.5, 1].includes(n) && value !== null && value !== undefined && value !== '') ? n : fallback;
}
function nonNegativeInt(value) {
  const n = Math.floor(Number(value));
  return (Number.isFinite(n) && n > 0) ? n : 0;
}
module.exports.byePointsOr = byePointsOr;
function prizePolicy(value) {
  return (value === 'ACCUMULATE') ? 'ACCUMULATE' : 'ONE_PRIZE';
}
module.exports.prizePolicy = prizePolicy;
function acceleration(value) {
  return (value === 'BAKU') ? 'BAKU' : 'NONE';
}
module.exports.acceleration = acceleration;
module.exports.nonNegativeInt = nonNegativeInt;

module.exports.convertToExport = async (tournament) => {
  return {
    uuid: tournament.uuid,
    name: tournament.name,
    tournament_type: tournament.tournament_type,
    rounds_number: tournament.rounds_number,
    table_start_number: (tournament.table_start_number) ? tournament.table_start_number : 1,
    ordering_sequence: (tournament.ordering_sequence) ? tournament.ordering_sequence : [],
    tiebreaks: (tournament.tiebreaks) ? tournament.tiebreaks : [],
    forfeit_win_points: forfeitWinPoints(tournament.forfeit_win_points),
    bye_points: forfeitWinPoints(tournament.bye_points),
    fide_color_exception: tournament.fide_color_exception === true,
    initial_color: initialColor(tournament.initial_color),
    requested_bye_points: byePointsOr(tournament.requested_bye_points, 0.5),
    requested_bye_max: nonNegativeInt(tournament.requested_bye_max),
    requested_bye_last_rounds: nonNegativeInt(tournament.requested_bye_last_rounds),
    general_prizes: nonNegativeInt(tournament.general_prizes),
    prize_policy: prizePolicy(tournament.prize_policy),
    acceleration: acceleration(tournament.acceleration),
    acceleration_ga_size: nonNegativeInt(tournament.acceleration_ga_size),
    acceleration_rounds: nonNegativeInt(tournament.acceleration_rounds),
    double_round_robin: tournament.double_round_robin === true,
    names_surname_first: tournament.names_surname_first === true,
    categories: (tournament.categories) ? await CategoryDTO.convertToExportList(tournament.categories) : [],
    event: (tournament.event) ? await EventDTO.convertToExport(tournament.event) : null,
    event_uuid: tournament.eventUuid,
  }
}

module.exports.convertToExportList = async (tournaments) => {
  let tournaments_export = [];
  let i = 0;
  for (let tournament of tournaments) {
    tournaments_export[i++] = await this.convertToExport(tournament);
  }


  return tournaments_export;
}


module.exports.convertToFile = async (tournament) => {
  return {
    uuid: tournament.uuid,
    name: tournament.name,
    tournament_type: tournament.tournament_type,
    rounds_number: tournament.rounds_number,
    table_start_number: (tournament.table_start_number) ? tournament.table_start_number : 1,
    ordering_sequence: (tournament.ordering_sequence) ? tournament.ordering_sequence : [],
    tiebreaks: (tournament.tiebreaks) ? tournament.tiebreaks : [],
    forfeit_win_points: forfeitWinPoints(tournament.forfeit_win_points),
    bye_points: forfeitWinPoints(tournament.bye_points),
    fide_color_exception: tournament.fide_color_exception === true,
    initial_color: initialColor(tournament.initial_color),
    requested_bye_points: byePointsOr(tournament.requested_bye_points, 0.5),
    requested_bye_max: nonNegativeInt(tournament.requested_bye_max),
    requested_bye_last_rounds: nonNegativeInt(tournament.requested_bye_last_rounds),
    general_prizes: nonNegativeInt(tournament.general_prizes),
    prize_policy: prizePolicy(tournament.prize_policy),
    acceleration: acceleration(tournament.acceleration),
    acceleration_ga_size: nonNegativeInt(tournament.acceleration_ga_size),
    acceleration_rounds: nonNegativeInt(tournament.acceleration_rounds),
    double_round_robin: tournament.double_round_robin === true,
    names_surname_first: tournament.names_surname_first === true,
    categories: (tournament.categories) ? await CategoryDTO.convertToExportList(tournament.categories) : [],
    rounds: (tournament.rounds) ? await RoundDTO.convertToExportList(tournament.rounds) : [],
  }
}
