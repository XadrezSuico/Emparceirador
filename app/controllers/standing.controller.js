const database = require('../db/db');
const fs = require('fs');
const path = require('path');
const Standings = require('../models/standing.model');

const dateHelper = require("../helpers/date.helper");

const StandingDTO = require("../dto/standing.dto")

const Players = require('../models/player.model');
const Rounds = require('../models/round.model');
const Tournaments = require('../models/tournament.model');
const Categories = require('../models/category.model');

const RoundsController = require("./round.controller");
const TournamentsController = require("./tournament.controller");
const PairingsController = require("./pairing.controller");
const crosstableHelper = require("../helpers/crosstable.helper");
const prizeHelper = require("../helpers/prize.helper");
const trfExport = require("../helpers/trf-export.helper");
const tournamentReport = require("../helpers/tournament-report.helper");
const PlayerDTO = require("../dto/player.dto");
const { dialog, BrowserWindow } = require("electron");

let pdf_func;

module.exports.setEvents = (ipcMain, generateAndOpenPdf) => {
  database.sync();

  pdf_func = generateAndOpenPdf;

  ipcMain.handle('controller.standings.listAll', listAll)
  ipcMain.handle('controller.standings.listFromPlayer', listFromPlayer)
  ipcMain.handle('controller.standings.listFromTournament', listFromTournament)
  ipcMain.handle('controller.standings.listFromRound', listFromRound)
  ipcMain.handle('controller.standings.listFromRoundNumber', listFromRoundNumber)
  ipcMain.handle('controller.standings.listFromCategory', listFromCategory)
  ipcMain.handle('controller.standings.listFromCategoryAndRoundNumber', listFromCategoryAndRoundNumber)
  ipcMain.handle('controller.standings.get', get)
  ipcMain.handle('controller.standings.removeByRound', removeByRound)

  ipcMain.handle('controller.standings.generateReport', generateReport)
  ipcMain.handle('controller.standings.crosstable', crosstable)
  ipcMain.handle('controller.standings.prizes', prizes)
  ipcMain.handle('controller.standings.trf', trf)
  ipcMain.handle('controller.standings.exportTrf', exportTrf)
  ipcMain.handle('controller.standings.exportReport', exportReport)
  ipcMain.handle('controller.standings.generatePrizesReport', generatePrizesReport)
  ipcMain.handle('controller.standings.generateCrosstableReport', generateCrosstableReport)
}

module.exports.create = create;
module.exports.listAll = listAll;
module.exports.listFromPlayer = listFromPlayer;
module.exports.listFromTournament = listFromTournament;
module.exports.listFromRound = listFromRound;
module.exports.listFromRoundNumber = listFromRoundNumber;
module.exports.listFromCategory = listFromCategory;
module.exports.listFromCategoryAndRoundNumber = listFromCategoryAndRoundNumber;
module.exports.get = get;
module.exports.getFromPlayerAndRound = getFromPlayerAndRound;
module.exports.update = update;
module.exports.remove = remove;
module.exports.removeByRound = removeByRound;
module.exports.removeByTournament = removeByTournament;

async function create(event, standing){
  try {
        // O sync já é feito na inicialização; repeti-lo a cada classificação
        // criada deixava o recálculo da classificação muito lento.
        const resultadoCreate = await Standings.create({
            round_number: standing.round_number,
            place: standing.place,
            category_place: standing.category_place,
            points: standing.points,
            tiebreaks: standing.tiebreaks,

            tournamentUuid: standing.tournament_uuid,
            playerUuid: standing.player_uuid,
            categoryUuid: standing.category_uuid,
            roundUuid: standing.round_uuid,
        })
        return {ok:1,error:0,data:{uuid:resultadoCreate.uuid}};
    } catch (error) {
        console.error(error);
    }
}

async function listAll() {
  try {
    const standings = await Standings.findAll();
    let standings_return = [];
    let i = 0;
    for(let standing of standings){
      let standing_return = {
        uuid: standing.uuid,
        place: standing.place,
        category_place: standing.category_place,
        round_number: standing.round_number,
        points: standing.points,
        tiebreaks: standing.tiebreaks,
        tournament_uuid: standing.tournamentUuid,
        player_uuid: standing.playerUuid,
        category_uuid: standing.categoryUuid,
        round_uuid: standing.roundUuid,
      };

      standings_return[i++] = standing_return;
    }
    return {ok:1,error:0,standings:standings_return};
  } catch (error) {
      console.error(error);
  }
}
async function listFromTournament(e,tournament_uuid) {
  try {
    const standings = await Standings.findAll({
      where:{
        tournamentUuid:tournament_uuid
      },
      order:[
        ["place","ASC"]
      ]
    });
    let standings_return = [];
    let i = 0;
    for(let standing of standings){
      let standing_return = {
        uuid: standing.uuid,
        place: standing.place,
        category_place: standing.category_place,
        round_number: standing.round_number,
        points: standing.points,
        tiebreaks: standing.tiebreaks,
        tournament_uuid: standing.tournamentUuid,
        player_uuid: standing.playerUuid,
        category_uuid: standing.categoryUuid,
        round_uuid: standing.roundUuid,
      };

      standings_return[i++] = standing_return;
    }
    return {ok:1,error:0,standings:standings_return};
  } catch (error) {
      console.error(error);
  }
}

async function listFromPlayer(e,tournament_uuid,player_uuid) {
  try {
    const standings = await Standings.findAll({
      where:{
        tournamentUuid:tournament_uuid,
        playerUuid:player_uuid,
      },
      order:[
        ["round_number","ASC"]
      ]
    });
    let standings_return = [];
    let i = 0;
    for(let standing of standings){
      let standing_return = {
        uuid: standing.uuid,
        place: standing.place,
        category_place: standing.category_place,
        round_number: standing.round_number,
        points: standing.points,
        tiebreaks: standing.tiebreaks,
        tournament_uuid: standing.tournamentUuid,
        player_uuid: standing.playerUuid,
        category_uuid: standing.categoryUuid,
        round_uuid: standing.roundUuid,
      };

      standings_return[i++] = standing_return;
    }
    return {ok:1,error:0,standings:standings_return};
  } catch (error) {
      console.error(error);
  }
}

async function listFromRound(e,tournament_uuid,round_uuid) {
  try {
    let standings = await Standings.findAll({
      where:{
        tournamentUuid:tournament_uuid,
        roundUuid:round_uuid,
      },
      // Empatados em tudo dividem a colocação: entre eles, pelo número inicial.
      order:[
        ["place","ASC"],
        [{ model: Players, as: "player" }, "start_number", "ASC"]
      ],
      include:[
        {
          model: Players,
          as: "player"
        },
        {
          model: Rounds,
          as: "round"
        },
        {
          model: Tournaments,
          as: "tournament"
        },
        {
          model: Categories,
          as: "category"
        }
      ]
    });
    return { ok: 1, error: 0, standings: await StandingDTO.convertToExportList(standings) };

  } catch (error) {
      console.error(error);
  }
}

async function listFromRoundNumber(e, tournament_uuid, round_number) {
  try {
    let round_request = await RoundsController.getByNumber(null,tournament_uuid,round_number);
    if(round_request.ok === 1){
      let round_uuid = round_request.round.uuid;

      return await listFromRound(null,tournament_uuid,round_uuid);
    }

  } catch (error) {
    console.error(error);
  }
}
async function listFromCategory(e,tournament_uuid,category_uuid=null,round_uuid=null) {
  try {
    let where = {
      tournamentUuid: tournament_uuid
    };
    if(category_uuid){
      where.categoryUuid = category_uuid
    }
    if(round_uuid){
      where.roundUuid = round_uuid
    }
    const standings = await Standings.findAll({
      where:where,
      // Empatados em tudo dividem a colocação: entre eles, pelo número inicial.
      order:[
        ["category_place","ASC"],
        [{ model: Players, as: "player" }, "start_number", "ASC"]
      ],
      include: [
        {
          model: Players,
          as: "player"
        },
        {
          model: Rounds,
          as: "round"
        },
        {
          model: Tournaments,
          as: "tournament"
        },
        {
          model: Categories,
          as: "category"
        }
      ]
    });
    return { ok: 1, error: 0, standings: await StandingDTO.convertToExportList(standings) };
  } catch (error) {
      console.error(error);
  }
}
async function listFromCategoryAndRoundNumber(e, tournament_uuid, category_uuid, round_number) {
  try {
    let round_request = await RoundsController.getByNumber(null, tournament_uuid, round_number);
    if (round_request.ok === 1) {
      let round_uuid = round_request.round.uuid;

      return await listFromCategory(null, tournament_uuid, category_uuid, round_uuid);
    }

  } catch (error) {
    console.error(error);
  }
}

async function get(e,uuid) {
  try {
    const standing = await Standings.findByPk(uuid);

    let standing_return = {
      uuid: standing.uuid,
      round_number: standing.round_number,
      place: standing.place,
      category_place: standing.category_place,
      name: standing.name,
      date_start: dateHelper.convertToBr(standing.date_start),
      date_finish: dateHelper.convertToBr(standing.date_finish),
      place: standing.place,
      time_control: standing.time_control
    };

    return {ok:1,error:0,standing:standing_return};
  } catch (error) {
      console.error(error);
  }
}

async function getFromPlayerAndRound(e, tournament_uuid, round_uuid, player_uuid) {
  try {
    const standing = await Standings.findOne({
      where:{
        tournamentUuid: tournament_uuid,
        roundUuid: round_uuid,
        playerUuid: player_uuid
      }
    });

    if(standing){
      return { ok: 1, error: 0, standing: await StandingDTO.convertToExport(standing) };
    }
    return {ok:0,error:1,message:"Classificação não encontrada"};

  } catch (error) {
    console.error(error);
  }
}


async function update(e,standing){
  try {
      let resultado = await Standings.update({
        round_number: standing.round_number,
        place: standing.place,
        category_place: standing.category_place,
        points: standing.points,
        tiebreaks: standing.tiebreaks,
      },{
        where:{
          uuid:standing.uuid
        }
      })
      return {ok:1,error:0};
    } catch (error) {
        console.error(error);
    }

}
async function remove(e,uuid) {
  try {
    let standing = await Standings.findByPk(uuid);

    if(standing){
      await Standings.destroy({
        where: {
          uuid: uuid
        }
      });
      return {ok:1,error:0};
    }else{
      return {ok:0,error:1,message:"Classificação não encontrada"};
    }

  } catch (error) {
      console.error(error);
  }
}
async function removeByRound(e, round_uuid) {
  try {
    await Standings.destroy({
      where: {
        roundUuid: round_uuid
      }
    });
    return { ok: 1, error: 0 };

  } catch (error) {
    console.error(error);
  }
}
async function removeByTournament(e, tournament_uuid) {
  try {
    await Standings.destroy({
      where: {
        tournamentUuid: tournament_uuid
      }
    });
    return { ok: 1, error: 0 };

  } catch (error) {
    console.error(error);
  }
}

async function generateReport(e, tournament_uuid, round_number, category_uuid) {
  try {
    let tournament_request = await TournamentsController.get(null, tournament_uuid);
    if (tournament_request.ok === 1) {
      let round_request = await RoundsController.getByNumber(null, tournament_uuid, round_number);
      if (round_request.ok === 1) {
        let round = round_request.round;
        pdf_func("print/tournament/".concat(tournament_uuid).concat("/standings/").concat(round.uuid).concat("/").concat(category_uuid));
        return { ok: 1, error: 0 };
      }else{
        return round_request;
      }
    }else{
      return tournament_request;
    }
  } catch (error) {
    console.error(error);
  }
  return { ok: 0, error: 1, message: "Erro ainda desconhecido" };
}

// Tabela cruzada até a rodada informada (ver helpers/crosstable.helper.js).
async function crosstable(e, tournament_uuid, round_number) {
  const tournament_request = await TournamentsController.get(null, tournament_uuid);
  if (!tournament_request || tournament_request.ok !== 1) return { ok: 0, error: 1, message: "Torneio não encontrado." };
  const standings_request = await listFromRoundNumber(null, tournament_uuid, Number(round_number));
  if (!standings_request || standings_request.ok !== 1) return { ok: 0, error: 1, message: "Classificação da rodada não encontrada." };
  const pairings_request = await PairingsController.listForTiebreaks(tournament_uuid, Number(round_number));
  if (!pairings_request || pairings_request.ok !== 1) return pairings_request;
  const table = crosstableHelper.build({
    tournament_type: tournament_request.tournament.tournament_type,
    standings: standings_request.standings,
    pairings: pairings_request.pairings,
    round_count: Number(round_number),
  });
  return { ok: 1, error: 0, crosstable: table };
}

async function generateCrosstableReport(e, tournament_uuid, round_number) {
  const round_request = await RoundsController.getByNumber(null, tournament_uuid, round_number);
  if (!round_request || round_request.ok !== 1) return round_request;
  await pdf_func("print/tournament/".concat(tournament_uuid).concat("/crosstable/").concat(round_request.round.uuid));
  return { ok: 1, error: 0 };
}

module.exports.crosstable = crosstable;

// Premiação a partir da classificação da rodada (ver helpers/prize.helper.js).
async function prizes(e, tournament_uuid, round_number) {
  const tournament_request = await TournamentsController.get(null, tournament_uuid);
  if (!tournament_request || tournament_request.ok !== 1) return { ok: 0, error: 1, message: "Torneio não encontrado." };
  const tournament = tournament_request.tournament;
  const standings_request = await listFromRoundNumber(null, tournament_uuid, Number(round_number));
  if (!standings_request || standings_request.ok !== 1) return { ok: 0, error: 1, message: "Classificação da rodada não encontrada." };
  const result = prizeHelper.build({
    standings: standings_request.standings,
    categories: tournament.categories,
    general_prizes: tournament.general_prizes,
    prize_policy: tournament.prize_policy,
  });
  return { ok: 1, error: 0, prizes: result };
}

async function generatePrizesReport(e, tournament_uuid, round_number) {
  const round_request = await RoundsController.getByNumber(null, tournament_uuid, round_number);
  if (!round_request || round_request.ok !== 1) return round_request;
  await pdf_func("print/tournament/".concat(tournament_uuid).concat("/prizes/").concat(round_request.round.uuid));
  return { ok: 1, error: 0 };
}

module.exports.prizes = prizes;

// Arquivo TRF da FIDE com os resultados até a rodada (ver helpers/trf-export.helper.js).
// options: { federation, city, chief_arbiter, deputy_arbiter }
async function trf(e, tournament_uuid, round_number, options = {}) {
  const tournament_request = await TournamentsController.get(null, tournament_uuid);
  if (!tournament_request || tournament_request.ok !== 1) return { ok: 0, error: 1, message: "Torneio não encontrado." };
  const standings_request = await listFromRoundNumber(null, tournament_uuid, Number(round_number));
  if (!standings_request || standings_request.ok !== 1) return { ok: 0, error: 1, message: "Classificação da rodada não encontrada." };
  const pairings_request = await PairingsController.listForTiebreaks(tournament_uuid, Number(round_number));
  if (!pairings_request || pairings_request.ok !== 1) return pairings_request;
  try {
    const content = trfExport.build({
      tournament: tournament_request.tournament,
      standings: standings_request.standings,
      pairings: pairings_request.pairings,
      round_count: Number(round_number),
      options: options || {},
    });
    return { ok: 1, error: 0, trf: content };
  } catch (error) {
    return { ok: 0, error: 1, message: "Não foi possível gerar o TRF: " + error.message + "." };
  }
}

async function exportTrf(e, tournament_uuid, round_number, options = {}) {
  const result = await trf(null, tournament_uuid, round_number, options);
  if (result.ok !== 1) return result;
  const win = (e && e.sender && BrowserWindow.fromWebContents(e.sender)) || BrowserWindow.getFocusedWindow();
  const dialog_options = {
    title: "Salvar arquivo TRF da FIDE",
    defaultPath: "torneio-rodada-".concat(round_number).concat(".trf"),
    filters: [{ name: "Arquivo TRF da FIDE", extensions: ["trf", "txt"] }],
    properties: ["createDirectory"],
  };
  const save_request = win ? await dialog.showSaveDialog(win, dialog_options) : await dialog.showSaveDialog(dialog_options);
  if (save_request.canceled || !save_request.filePath) return { ok: 0, error: 0, canceled: 1 };
  try {
    await fs.promises.writeFile(save_request.filePath, result.trf, "ascii");
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível salvar o arquivo TRF (" + (error.code || error.message) + "). Se ele estiver aberto em outro programa, feche-o e tente de novo." };
  }
  return { ok: 1, error: 0, file_path: save_request.filePath };
}

module.exports.trf = trf;

// Relatório completo do torneio até a rodada (classificação, tabela cruzada,
// premiação, rodadas e jogadores), para exportar em Excel ou HTML
// (helpers/tournament-report.helper.js).
async function report(e, tournament_uuid, round_number) {
  const tournament_request = await TournamentsController.get(null, tournament_uuid);
  if (!tournament_request || tournament_request.ok !== 1) return { ok: 0, error: 1, message: "Torneio não encontrado." };
  const tournament = tournament_request.tournament;
  const standings_request = await listFromRoundNumber(null, tournament_uuid, Number(round_number));
  if (!standings_request || standings_request.ok !== 1) return { ok: 0, error: 1, message: "Classificação da rodada não encontrada." };
  const pairings_request = await PairingsController.listForTiebreaks(tournament_uuid, Number(round_number));
  if (!pairings_request || pairings_request.ok !== 1) return pairings_request;
  try {
    const players = await Players.findAll({ where: { tournamentUuid: tournament_uuid }, include: [{ model: Categories, as: "category" }] });
    const prizes_result = prizeHelper.build({
      standings: standings_request.standings,
      categories: tournament.categories,
      general_prizes: tournament.general_prizes,
      prize_policy: tournament.prize_policy,
    });
    let last_round = Number(tournament.rounds_number);
    if (tournament.tournament_type !== "SWISS") {
      const last_round_request = await RoundsController.getLastRound(null, tournament_uuid);
      last_round = (last_round_request && last_round_request.ok === 1) ? Number(last_round_request.round.number) : Number(round_number);
    }
    const content = tournamentReport.build({
      last_round,
      event: tournament.event,
      tournament,
      standings: standings_request.standings,
      players: await PlayerDTO.convertToExportList(players),
      pairings: pairings_request.pairings,
      round_count: Number(round_number),
      prizes: prizes_result,
    });
    return { ok: 1, error: 0, report: content };
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível montar o relatório: " + error.message + "." };
  }
}

const REPORT_FORMATS = {
  xlsx: { title: "Salvar planilha do Excel", extension: "xlsx", filter: "Planilha do Excel", render: tournamentReport.toXlsx },
  html: { title: "Salvar página HTML", extension: "html", filter: "Página HTML", render: (r) => Buffer.from(tournamentReport.toHtml(r), "utf8") },
};

function fileNamePart(text) {
  return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

async function exportReport(e, tournament_uuid, round_number, format) {
  const spec = REPORT_FORMATS[format];
  if (!spec) return { ok: 0, error: 1, message: "Formato de exportação desconhecido." };
  const result = await report(null, tournament_uuid, round_number);
  if (result.ok !== 1) return result;
  let content;
  try {
    content = spec.render(result.report);
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível gerar o arquivo: " + error.message + "." };
  }
  const win = (e && e.sender && BrowserWindow.fromWebContents(e.sender)) || BrowserWindow.getFocusedWindow();
  const dialog_options = {
    title: spec.title,
    defaultPath: (fileNamePart(result.report.tournament_name) || "torneio").concat("-rodada-").concat(String(round_number)).concat(".").concat(spec.extension),
    filters: [{ name: spec.filter, extensions: [spec.extension] }],
    properties: ["createDirectory"],
  };
  const save_request = win ? await dialog.showSaveDialog(win, dialog_options) : await dialog.showSaveDialog(dialog_options);
  if (save_request.canceled || !save_request.filePath) return { ok: 0, error: 0, canceled: 1 };
  try {
    await fs.promises.writeFile(save_request.filePath, content);
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível salvar o arquivo (" + (error.code || error.message) + "). Se ele estiver aberto em outro programa, feche-o e tente de novo." };
  }
  return { ok: 1, error: 0, file_path: save_request.filePath };
}

module.exports.report = report;
