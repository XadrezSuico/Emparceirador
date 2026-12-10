const database = require('../db/db');
const fs = require('fs');
const path = require('path');
const { ipcMain } = require('electron');
const { afterCommit, withTransaction } = require('../db/transaction');
const { uuid } = require('uuidv4');

const Players = require('../models/player.model');
const Tournaments = require('../models/tournament.model');
const Categories = require('../models/category.model');
const Standings = require('../models/standing.model');
const Pairings = require('../models/pairing.model');
const Rounds = require('../models/round.model');
const { Op } = require('sequelize');

const CategoriesController = require('../controllers/category.controller');
const TournamentsController = require('../controllers/tournament.controller');
const PairingsController = require('../controllers/pairing.controller');
const RoundsController = require('../controllers/round.controller');

// const PlayerReports = require('../reports/player.report');

const dateHelper = require("../helpers/date.helper");
const orderingHelper = require("../helpers/ordering.helper");
const requestedBye = require("../helpers/requested-bye.helper");

const PlayerDTO = require("../dto/player.dto");

let pdf_func;

module.exports.setEvents = (ipcMain, generateAndOpenPdf) => {
  database.sync();

  pdf_func = generateAndOpenPdf;

  ipcMain.handle('controller.players.listAll', listAll)
  ipcMain.handle('controller.players.listByTournament', listFromTournament)
  ipcMain.handle('controller.players.listFromTournamentByPoints', listFromTournamentByPoints)
  ipcMain.handle('controller.players.create', create)
  ipcMain.handle('controller.players.get', get)
  ipcMain.handle('controller.players.update', update)
  ipcMain.handle('controller.players.remove', remove)
  ipcMain.handle('controller.players.withdraw', withdraw)
  ipcMain.handle('controller.players.reorderPlayers', reorderPlayers)
  ipcMain.handle('controller.players.generateReport', generateReport)
}

module.exports.listAll = listAll;
module.exports.listByTournament = listFromTournament;
module.exports.listFromTournament = listFromTournament;
module.exports.listFromTournamentByPoints = listFromTournamentByPoints;
module.exports.create = create;
module.exports.import = Import;
module.exports.get = get;
module.exports.update = update;
module.exports.remove = remove;
module.exports.withdraw = withdraw;
module.exports.reorderPlayers = reorderPlayers;
module.exports.generateTemporaryTournamentInfos = generateTemporaryTournamentInfos;

// Títulos FIDE aceitos (o resto vira vazio).
const TITLES = ["GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM"];
function normalizeTitle(title) {
  let value = String(title || "").trim().toUpperCase();
  return TITLES.includes(value) ? value : null;
}
// Federação: código de 3 letras da FIDE (ex.: BRA).
function normalizeFederation(federation) {
  let value = String(federation || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(value) ? value : null;
}
function normalizeSex(sex) {
  let value = String(sex || "").trim().toUpperCase();
  return (value === "M" || value === "F") ? value : null;
}
module.exports.normalizeTitle = normalizeTitle;
module.exports.normalizeFederation = normalizeFederation;
module.exports.normalizeSex = normalizeSex;
module.exports.TITLES = TITLES;

// '' (nenhuma categoria escolhida) não é um UUID válido e viola a chave estrangeira
// categoryUuid -> categories.uuid. Usado na importação, que aceita arquivos antigos
// com jogadores sem categoria.
function normalizeCategoryUuid(category_uuid) {
  return (category_uuid) ? category_uuid : null;
}

// A categoria é obrigatória no cadastro e na edição e precisa ser do mesmo torneio.
// Devolve a mensagem de erro, ou null se estiver tudo certo.
async function validateCategory(tournament_uuid, category_uuid) {
  if (!category_uuid) {
    return "Selecione a categoria do jogador.";
  }
  let category = await Categories.findOne({ where: { uuid: category_uuid, tournamentUuid: tournament_uuid } });
  if (!category) {
    return "A categoria selecionada não existe neste torneio.";
  }
  return null;
}

function errorMessage(prefix, error) {
  if (error && error.name === 'SequelizeForeignKeyConstraintError') {
    return prefix.concat(" A categoria ou o torneio informado não existe.");
  }
  return prefix.concat((error && error.message) ? " ".concat(error.message) : "");
}

// Nome usado para comparar duplicidade: ignora espaços extras, maiúsculas/minúsculas
// e acentos ("João  Silva " == "joao silva"): o mesmo jogador digitado com e sem
// acento não pode entrar duas vezes no torneio.
function normalizePlayerName(name) {
  return String(name || "").normalize('NFD').replace(/[\u0300-\u036f]/g, "")
    .trim().replace(/\s+/g, " ").toLocaleLowerCase('pt-BR');
}

// Ratings: em branco, ou número inteiro de 0 a 9999 (antes aceitava texto e
// valores negativos). Devolve { ok: 1, values } com os números, ou { ok: 0, message }.
const RATING_FIELDS = [
  ['fide_rating', 'Rating FIDE'],
  ['nat_rating', 'Rating Nacional'],
  ['xz_rating', 'Rating XadrezSuíço'],
  ['int_rating', 'Rating Interno'],
];
function validateRatings(player) {
  let values = {};
  for (let [field, label] of RATING_FIELDS) {
    let raw = player[field];
    let text = (raw === null || raw === undefined) ? '' : String(raw).trim();
    if (text === '') { values[field] = null; continue; }
    if (!/^\d+$/.test(text) || Number(text) > 9999) {
      return { ok: 0, message: label.concat(" inválido (\"").concat(text).concat("\"): use um número inteiro de 0 a 9999, ou deixe em branco.") };
    }
    values[field] = Number(text);
  }
  return { ok: 1, values: values };
}

// Rating vindo de arquivo (importação/cópia): o que não for um rating válido
// vira "sem rating", sem recusar a importação (ver cleanTextRatings em db/migrations.js).
function importedRating(value) {
  let text = (value === null || value === undefined) ? '' : String(value).trim();
  return (/^\d+$/.test(text) && Number(text) <= 9999) ? Number(text) : null;
}

// Confere data de nascimento e ratings digitados na tela.
function validatePlayerFields(player) {
  let borndate = dateHelper.validateBorndate(player.borndate);
  if (borndate.ok !== 1) return borndate;
  let ratings = validateRatings(player);
  if (ratings.ok !== 1) return ratings;
  return { ok: 1, borndate: borndate.sql, ratings: ratings.values };
}

function cleanPlayerName(name) {
  return String(name || "").trim().replace(/\s+/g, " ");
}

async function findPlayerWithSameName(tournament_uuid, name, ignore_uuid = null) {
  let normalized = normalizePlayerName(name);
  let players = await Players.findAll({
    attributes: ['uuid', 'name', 'start_number'],
    where: {
      tournamentUuid: tournament_uuid
    }
  });
  for (let player of players) {
    if (player.uuid !== ignore_uuid && normalizePlayerName(player.name) === normalized) {
      return player;
    }
  }
  return null;
}

function duplicatedNameMessage(player) {
  return "Já existe um jogador com o nome \"".concat(player.name).concat("\" neste torneio (No. ").concat(String(player.start_number)).concat(").");
}

async function need_export(player_uuid) {
  // Dentro de uma transação, exporta só depois do commit (ver db/transaction.js).
  if (afterCommit("player:".concat(player_uuid), () => need_export(player_uuid))) return;
  let player_request = await get(null, player_uuid);
  if (player_request.ok === 1) {
    ipcMain.emit("controller.tournaments.need_export", player_request.player.tournament_uuid);
  }
}
async function create(event, tournament_uuid, player){
  if (!player || !player.name || !String(player.name).trim()) {
    return { ok: 0, error: 1, message: "Informe o nome do jogador." };
  }
  let fields = validatePlayerFields(player);
  if (fields.ok !== 1) return { ok: 0, error: 1, message: fields.message };
  try {
      let same_name_player = await findPlayerWithSameName(tournament_uuid, player.name);
      if (same_name_player) {
        return { ok: 0, error: 1, message: duplicatedNameMessage(same_name_player) };
      }

      let category_error = await validateCategory(tournament_uuid, player.category_uuid);
      if (category_error) {
        return { ok: 0, error: 1, message: category_error };
      }

      let rounds_out = [];
      let tournament_request = await TournamentsController.get(null,tournament_uuid);
      if(tournament_request.ok === 1){
        // No todos-contra-todos as rodadas são geradas de uma vez com os inscritos:
        // quem entrasse depois ficava na classificação sem nenhuma partida.
        if(tournament_request.tournament.tournament_type !== "SWISS"){
          let paired_rounds = await Rounds.count({ where: { tournamentUuid: tournament_uuid } });
          if (paired_rounds > 0) {
            return { ok: 0, error: 1, message: "O torneio todos-contra-todos já foi emparceirado: não é possível incluir jogadores. Para incluir, desfaça o emparceiramento (todas as rodadas são refeitas com o novo jogador)." };
          }
        }
        if(tournament_request.tournament.tournament_type === "SWISS"){
          for(let i = 1; i<=tournament_request.tournament.rounds_number;i++){
            rounds_out[i] = {
              status:true,
              points:0,
              not_registered: false
            }
          }
          let last_round_request = await RoundsController.getLastRound(null, tournament_uuid);
          if(last_round_request.ok === 1){
            for(let i = 1; i <= last_round_request.round.number; i++){
              if (rounds_out[i]){
                rounds_out[i].status = false;
                rounds_out[i].not_registered = true;
              }else{
                rounds_out[i] = {
                  status: false,
                  points: 0,
                  not_registered: true
                }
              }
            }
          }
        }
      }
      let resultadoCreate = await Players.create({
        name: cleanPlayerName(player.name),
        city: player.city,
        club: player.club,

        start_number: (await getLastNumber(tournament_uuid)) + 1,

        borndate: fields.borndate,

        int_id: player.int_id,
        int_rating: fields.ratings.int_rating,

        xz_id: player.xz_id,
        xz_rating: fields.ratings.xz_rating,

        nat_id: player.nat_id,
        nat_rating: fields.ratings.nat_rating,

        fide_id: player.fide_id,
        fide_rating: fields.ratings.fide_rating,
        title: normalizeTitle(player.title),
        federation: normalizeFederation(player.federation),
        sex: normalizeSex(player.sex),

        rounds_out: rounds_out,

        categoryUuid: normalizeCategoryUuid(player.category_uuid),
        tournamentUuid: tournament_uuid,
      })
      need_export(resultadoCreate.uuid);

      return {ok:1,error:0,data:{uuid:resultadoCreate.uuid}};
    } catch (error) {
        console.error(error);
        return { ok: 0, error: 1, message: errorMessage("Não foi possível salvar o jogador.", error) };
    }
}

async function Import(event, tournament_uuid, player, is_import = false) {
  try {
    let rounds_out = [];
    let tournament_request = await TournamentsController.get(null, tournament_uuid);
    if (tournament_request.ok === 1) {
      if (tournament_request.tournament.tournament_type === "SWISS") {
        for (let i = 1; i <= tournament_request.tournament.rounds_number; i++) {
          rounds_out[i] = {
            status: true,
            points: 0,
            not_registered: false
          }
        }
        let last_round_request = await RoundsController.getLastRound(null, tournament_uuid);
        if (last_round_request.ok === 1) {
          for (let i = 1; i <= last_round_request.round.number; i++) {
            if (rounds_out[i]) {
              rounds_out[i].status = false;
              rounds_out[i].not_registered = true;
            } else {
              rounds_out[i] = {
                status: false,
                points: 0,
                not_registered: true
              }
            }
          }
        }
      }
    }
    let resultadoCreate = await Players.create({
      uuid: (player.uuid) ? player.uuid : uuid(),
      name: player.name,
      city: player.city,
      club: player.club,

      // Arquivo do evento (importação ou cópia de segurança): mantém o número
      // inicial e as rodadas habilitadas gravados. Antes os números eram refeitos
      // na ordem do arquivo e as ausências/retiradas se perdiam, e o
      // emparceiramento das rodadas seguintes mudava.
      start_number: (is_import && Number.isInteger(Number(player.start_number)) && Number(player.start_number) > 0)
        ? Number(player.start_number)
        : (await getLastNumber(tournament_uuid)) + 1,

      borndate: (player.borndate) ? dateHelper.convertToSql(player.borndate) : null,

      int_id: player.int_id,
      int_rating: importedRating(player.int_rating),

      xz_id: player.xz_id,
      xz_rating: importedRating(player.xz_rating),

      nat_id: player.nat_id,
      nat_rating: importedRating(player.nat_rating),

      fide_id: player.fide_id,
      fide_rating: importedRating(player.fide_rating),
      title: normalizeTitle(player.title),
      federation: normalizeFederation(player.federation),
      sex: normalizeSex(player.sex),

      rounds_out: (is_import && player.rounds_out) ? player.rounds_out : rounds_out,

      categoryUuid: normalizeCategoryUuid(player.category_uuid),
      tournamentUuid: tournament_uuid,
    })

    return { ok: 1, error: 0, data: { uuid: resultadoCreate.uuid } };
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: errorMessage("Não foi possível importar o jogador.", error) };
  }
}

async function listAll() {
  try {
    let players = await Players.findAll();
    let players_return = [];
    let i = 0;
    for(let player of players){
      players_return[i++] = await PlayerDTO.convertToExport(player);
    }
    return {ok:1,error:0,players:players_return};
  } catch (error) {
      console.error(error);
  }
}

async function listFromTournament(event,tournament_uuid, orderings = []) {
  try {
    let players;
    if(orderings.length > 0){
      let orders = [];

      let j = 0;
      for(let ordering of orderings){
        let ordering_sql = orderingHelper.orderingSqlField(ordering);
        if(ordering_sql){
          orders[j++] = ordering_sql;
        }
      }

      players = await Players.findAll({
        where: {
          tournamentUuid: tournament_uuid
        },
        order: orders,
        include: [
          {
            model: Categories,
            as: 'category'
          },
          {
            model: Standings,
            as: 'standings',
            order: [
              ["round_number", "DESC"]
            ]
          }
        ]
      });
    }else{
      players = await Players.findAll({
        where: {
          tournamentUuid: tournament_uuid
        },
        include: [
          {
            model: Categories,
            as: 'category'
          },
          {
            model: Standings,
            as: 'standings',
            order: [
              ["round_number", "DESC"]
            ]
          }
        ]
      });
    }

    return { ok: 1, error: 0, players: await PlayerDTO.convertToExportList(players)};
  } catch (error) {
      console.error(error);
  }
}


async function listFromTournamentByPoints(event,tournament_uuid, orderings = []) {
  try {
    let players;

    if(orderings.length > 0){
      let orders = [];

      let j = 0;
      for(let ordering of orderings){
        let ordering_sql = orderingHelper.orderingSqlField(ordering);
        if(ordering_sql){
          orders[j++] = ordering_sql;
        }
      }

      players = await Players.findAll({
        where: {
          tournamentUuid: tournament_uuid
        },
        order: orders,

        include: [
          {
            model: Categories,
            as: 'category'
          },
          {
            model: Standings,
            as: 'standings',
            order: [
              ["round_number", "DESC"]
            ]
          }
        ]
      });
    }else{
      players = await Players.findAll({
        where: {
          tournamentUuid: tournament_uuid
        },

        include: [
          {
            model: Categories,
            as: 'category'
          },
          {
            model: Standings,
            as: 'standings',
            order:[
              ["round_number","DESC"]
            ]
          }
        ]
      });
    }


    let groups_return = [];
    let i = [];
    for(let player of players){
      let standing = player.standings[0];

      let round_config;
      if (player.rounds_out) {
        if (player.rounds_out[standing.round_number + 1]){
          round_config = player.rounds_out[standing.round_number + 1];
        }else{
          round_config = {
            points:0,
            status:true
          }
          player.rounds_out[standing.round_number + 1] = round_config;
        }
      } else {
        round_config = {
          points: 0,
          status: true
        }
        player.rounds_out = [];
        player.rounds_out[standing.round_number + 1] = round_config;
      }

      if(round_config.status){

        if (!i[standing.points]) {
          i[standing.points] = 0;
        }

        if (!groups_return[String(standing.points)]) {
          groups_return[String(standing.points)] = [];
        }

        groups_return[String(standing.points)][(i[standing.points]++)] = await PlayerDTO.convertToExport(player);
      }else{
        if (!i[-1]) {
          i[-1] = 0;
        }

        if (!groups_return[String(-1)]) {
          groups_return[String(-1)] = [];
        }

        groups_return[String(-1)][(i[-1]++)] = await PlayerDTO.convertToExport(player);
      }
    }
    return {ok:1,error:0,group_points:groups_return};
  } catch (error) {
      console.error(error);
  }
  return {ok:0,error:1,message:"Erro desconhecido"};
}

async function get(e,uuid) {
  try {
    let player = await Players.findByPk(uuid);


    if (player) {
      return { ok: 1, error: 0, player: await PlayerDTO.convertToExport(player) };
    }
    return { ok: 0, error: 1, message: "Jogador não encontrado" }
  } catch (error) {
      console.error(error);
  }
}

async function update(e,player){
  if (!player || !player.name || !String(player.name).trim()) {
    return { ok: 0, error: 1, message: "Informe o nome do jogador." };
  }
  let fields = validatePlayerFields(player);
  if (fields.ok !== 1) return { ok: 0, error: 1, message: fields.message };
  try {
      let current_player = await Players.findByPk(player.uuid);
      if (!current_player) {
        return { ok: 0, error: 1, message: "Jogador não encontrado." };
      }
      let category_error = await validateCategory(current_player.tournamentUuid, player.category_uuid);
      if (category_error) {
        return { ok: 0, error: 1, message: category_error };
      }
      // Bye pedido: limites do regulamento do torneio.
      let tournament_request = await TournamentsController.get(null, current_player.tournamentUuid);
      if (tournament_request && tournament_request.ok === 1) {
        let last_round = await Rounds.max('number', { where: { tournamentUuid: current_player.tournamentUuid } });
        let bye_error = requestedBye.validate(tournament_request.tournament, player.rounds_out, Number(last_round) || 0, current_player.rounds_out || {});
        if (bye_error) return { ok: 0, error: 1, message: bye_error };
      }
      // Só valida quando o nome muda: torneios antigos podem já ter nomes
      // repetidos, e editar outros dados desses jogadores precisa continuar possível.
      if (normalizePlayerName(player.name) !== normalizePlayerName(current_player.name)) {
        let same_name_player = await findPlayerWithSameName(current_player.tournamentUuid, player.name, player.uuid);
        if (same_name_player) {
          return { ok: 0, error: 1, message: duplicatedNameMessage(same_name_player) };
        }
      }

      let resultado = await Players.update({
        start_number: player.start_number,

        name: cleanPlayerName(player.name),
        city: player.city,
        club: player.club,

        borndate: fields.borndate,

        int_id: player.int_id,
        int_rating: fields.ratings.int_rating,

        xz_id: player.xz_id,
        xz_rating: fields.ratings.xz_rating,

        nat_id: player.nat_id,
        nat_rating: fields.ratings.nat_rating,

        fide_id: player.fide_id,
        fide_rating: fields.ratings.fide_rating,
        title: normalizeTitle(player.title),
        federation: normalizeFederation(player.federation),
        sex: normalizeSex(player.sex),

        categoryUuid: normalizeCategoryUuid(player.category_uuid),
        rounds_out: player.rounds_out,
      },{
        where:{
          uuid:player.uuid
        }
      })
      need_export(player.uuid);

      return {ok:1,error:0};
    } catch (error) {
        console.error(error);
        return { ok: 0, error: 1, message: errorMessage("Não foi possível salvar o jogador.", error) };
    }

}

async function getLastNumber(tournament_uuid){
  // Usa o maior número inicial já atribuído, e não a quantidade de jogadores:
  // após excluir um jogador, a contagem gerava números iniciais repetidos.
  let max = await Players.max('start_number', {
    where: {
      tournamentUuid: tournament_uuid
    }
  });
  return (Number.isFinite(max)) ? max : 0;
}

// Retira o jogador do torneio (desistência, eliminação por W.O. etc.): fica de
// fora de todas as rodadas ainda não emparceiradas, com 0 ponto, e continua na
// classificação com o que já fez. É o mesmo que desmarcar essas rodadas em
// "Rodadas Habilitadas para Este Jogador"; dá para desfazer por lá.
async function withdraw(e, uuid) {
  try {
    let player = await Players.findByPk(uuid);
    if (!player) return { ok: 0, error: 1, message: "Jogador não encontrado." };

    let tournament_request = await TournamentsController.get(null, player.tournamentUuid);
    if (tournament_request.ok !== 1) return { ok: 0, error: 1, message: "Torneio não encontrado." };
    let tournament = tournament_request.tournament;
    if (tournament.tournament_type !== "SWISS") {
      return { ok: 0, error: 1, message: "A retirada por rodadas só existe no sistema suíço." };
    }

    let last_round_request = await RoundsController.getLastRound(null, player.tournamentUuid);
    let from = ((last_round_request && last_round_request.ok === 1) ? Number(last_round_request.round.number) : 0) + 1;
    let to = Number(tournament.rounds_number);
    if (from > to) {
      return { ok: 0, error: 1, message: "Todas as rodadas do torneio já foram emparceiradas: não há rodadas para retirar o jogador." };
    }

    let current = player.rounds_out || [];
    let rounds_out = Array.isArray(current) ? current.slice() : Object.assign({}, current);
    for (let i = from; i <= to; i++) {
      rounds_out[i] = Object.assign({}, rounds_out[i] || {}, { status: false, points: 0 });
    }
    await Players.update({ rounds_out: rounds_out }, { where: { uuid: uuid } });
    need_export(uuid);
    return { ok: 1, error: 0, data: { from: from, to: to } };
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: errorMessage("Não foi possível retirar o jogador.", error) };
  }
}

async function remove(e,uuid, is_delete_event = false) {
  try {
    let player = await Players.findByPk(uuid);

    if (player) {
      // Apagar um jogador apaga em cascata as partidas dele, e os adversários
      // perdiam os pontos ganhos contra ele (inclusive por W.O.). Quem já foi
      // emparceirado sai do torneio desmarcando as rodadas restantes.
      if (!is_delete_event) {
        let games = await Pairings.count({
          where: { [Op.or]: [{ player_a_uuid: uuid }, { player_b_uuid: uuid }] }
        });
        if (games > 0) {
          return {
            ok: 0, error: 1,
            message: "Este jogador já foi emparceirado e não pode ser apagado: as partidas dele seriam apagadas junto, e os adversários perderiam os pontos ganhos contra ele. " +
              "Para tirá-lo do torneio, use o botão \"Retirar\" (ele sai das próximas rodadas com 0 ponto e continua na classificação). " +
              "Se ele só aparece na rodada atual, ainda sem resultados, desfaça o emparceiramento dessa rodada antes de apagar."
          };
        }
      }
      let rows = await Players.destroy({
        where: {
          uuid: uuid
        }
      });
      if(rows === 1){
        if (!is_delete_event) ipcMain.emit("controller.tournaments.need_export", player.tournamentUuid);
        return { ok: 1, error: 0 };
      }else{
        return { ok: 0, error: 1, message: "Erro ainda desconhecido" };
      }
    }else{
      return {ok:0,error:1,message:"Jogador não encontrado"};
    }

  } catch (error) {
      console.error(error);
      return { ok: 0, error: 1, message: errorMessage("Não foi possível apagar o jogador.", error) };
  }
}

async function generateReport(e, tournament_uuid){
  try{
    let retorno = await listFromTournament(null, tournament_uuid);
    if (retorno.ok === 1) {
      pdf_func("print/tournament/".concat(tournament_uuid).concat("/players"));
      return { ok: 1, error: 0 };
    }
  } catch(error) {
    console.error(error);
  }
  return { ok: 0, error: 1, message: "Erro ainda desconhecido" };
}

async function reorderPlayers(e,tournament_uuid) {
  // Zera e regrava os números iniciais numa transação: se falhar no meio, os
  // números antigos ficam como estavam.
  return withTransaction(() => reorderPlayersSteps(e, tournament_uuid));
}

async function reorderPlayersSteps(e,tournament_uuid) {
  try {
    let retorno_tournament = await TournamentsController.get(null,tournament_uuid);
    if(retorno_tournament.ok === 1){
      let tournament = retorno_tournament.tournament;

      // Os números iniciais definem o emparceiramento (cabeças de chave): depois
      // da 1ª rodada não mudam mais. Quem se inscreve depois recebe o próximo número.
      let paired_rounds = await Rounds.count({ where: { tournamentUuid: tournament_uuid } });
      if (paired_rounds > 0) {
        return { ok: 0, error: 1, message: "O torneio já tem rodada emparceirada: os números iniciais não podem mais ser reordenados, porque o emparceiramento das próximas rodadas depende deles. Jogadores inscritos depois recebem o próximo número." };
      }

      // Ordem configurada no torneio; nos empates (ex.: mesmo rating), ordem
      // alfabética e depois a de inscrição, para o resultado ser sempre o mesmo.
      // Sem ordenação configurada: no suíço, a padrão da FIDE (rating, depois
      // alfabética); nos demais, mantém a ordem atual (de inscrição).
      // Antes os números eram zerados antes de ordenar: com a ordenação
      // "Número inicial" todos ficavam empatados e a ordem saía ao acaso.
      let orders = orderingHelper.orderingFor(tournament).map((ordering) => orderingHelper.orderingSqlField(ordering)).filter(Boolean);
      if (orders.length > 0) orders.push(["name", "ASC"]);
      orders.push(["start_number", "ASC"], ["createdAt", "ASC"]);
      let players = await Players.findAll({ where: { tournamentUuid: tournament_uuid }, order: orders });

      // Atualiza apenas o número inicial (sem passar pela validação completa
      // de update, que recusaria torneios antigos com nomes repetidos) e
      // espera cada gravação.
      let i = 1;
      for(let player of players){
        await Players.update({ start_number: i++ }, { where: { uuid: player.uuid } });
      }
      ipcMain.emit("controller.tournaments.need_export", tournament_uuid);

      return {ok:1,error:0};
    }
    return {ok:0,error:1,message:""};

  } catch (error) {
      console.error(error);
  }
}

async function generateTemporaryTournamentInfos(e,tournament_uuid){
  // let players_return = await listFromTournament(null, tournament_uuid);
  // if(players_return.ok === 1){
  //   for(let player of players_return.players){
  //     player.temporary_tournament_info = [{points:0}];

  //     let rounds_return = await RoundsController.listFromTournament(null,tournament_uuid);
  //     if(rounds_return.ok === 1){
  //       for(let ri = 0; ri < rounds_return.rounds.length; ri++){
  //         let round = rounds_return.rounds[ri];
  //         player.temporary_tournament_info[round.number] = {
  //           points: 0
  //         }

  //         let pairings_return = await PairingsController.listPlayerPairings(null,tournament_uuid,player.uuid, round.number);
  //         console.log(pairings_return);
  //         if(pairings_return.ok === 1){
  //           for(let player_pairing of pairings_return.player_pairings){
  //             if(player_pairing){
  //               if(player_pairing.place === "a"){
  //                 if(!player_pairing.pairing.player_a_wo){
  //                   player.temporary_tournament_info[round.number].points = player.temporary_tournament_info[round.number].points + player_pairing.pairing.player_a_result;
  //                 }
  //               }else{
  //                 if(!player_pairing.pairing.player_b_wo){
  //                   player.temporary_tournament_info[round.number].points = player.temporary_tournament_info[round.number].points + player_pairing.pairing.player_b_result;
  //                 }
  //               }
  //             }
  //           }
  //         }
  //       }
  //     }


  //     await update(null,player);
  //   }
  //   return {ok:1,error:0};
  // }
  return {ok:0,error:1,message:"Erro desconhecido"};
}
