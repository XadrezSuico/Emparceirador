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
    categories: (tournament.categories) ? await CategoryDTO.convertToExportList(tournament.categories) : [],
    rounds: (tournament.rounds) ? await RoundDTO.convertToExportList(tournament.rounds) : [],
  }
}
