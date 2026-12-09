const database = require('../db/db');
const Rounds = require('../models/round.model');
const { ipcMain } = require('electron');
const { afterCommit, withTransaction } = require('../db/transaction');
const backup = require('../db/backup');
const { uuid } = require('uuidv4');
const crypto = require('crypto');

const PlayersController = require('../controllers/player.controller');
const PairingsController = require('../controllers/pairing.controller');
const TournamentsController = require('../controllers/tournament.controller');
const StandingsController = require('../controllers/standing.controller');
const TiebreaksController = require('../controllers/tiebreak.controller');

const dateHelper = require("../helpers/date.helper");
const requestedBye = require("../helpers/requested-bye.helper");
const RoundDTO = require("../dto/round.dto");
const Tournaments = require('../models/tournament.model');
const Categories = require('../models/category.basic.model');

// Tabelas de Berger da FIDE (C.05). A robin-js não as seguia.
const { bergerRounds } = require('../helpers/berger.helper');
const swissRules = require('../helpers/swiss-rules.helper');
const unplayedRounds = require('../helpers/unplayed-rounds.helper');
const bbpPairings = require('../helpers/bbp-pairings.helper');
const manualPairing = require('../helpers/manual-pairing.helper');
const baku = require('../helpers/baku.helper');
const Pairings = require('../models/pairing.model');

module.exports.setEvents = (ipcMain) => {
  database.sync();

  ipcMain.handle('controller.rounds.listAll', listAll)
  ipcMain.handle('controller.rounds.listFromTournament', listFromTournament)
  ipcMain.handle('controller.rounds.create', create)
  ipcMain.handle('controller.rounds.get', get)
  ipcMain.handle('controller.rounds.update', update)
  ipcMain.handle('controller.rounds.getLastRound', getLastRound)
  ipcMain.handle('controller.rounds.getByNumber', getByNumber)
  ipcMain.handle('controller.rounds.generateRound', generateRound)
  ipcMain.handle('controller.rounds.canGenerateNewRound', canGenerateNewRound)
  ipcMain.handle('controller.rounds.unPairRound', unPairRound)
  ipcMain.handle('controller.rounds.adjustPairings', adjustPairings)
  ipcMain.handle('controller.rounds.updateStandings', updateStandings)
  ipcMain.handle('controller.rounds.updateStandingsFromTournament', updateStandingsFromTournament)

  ipcMain.addListener("controller.rounds.need_export", need_export);
}

module.exports.listAll = listAll;
module.exports.listFromTournament = listFromTournament;
module.exports.listByTournament = listFromTournament;
module.exports.create = create;
module.exports.import = Import;
module.exports.get = get;
module.exports.update = update;
module.exports.getLastRound = getLastRound;
module.exports.getByNumber = getByNumber;
module.exports.generateRound = generateRound;
module.exports.canGenerateNewRound = canGenerateNewRound;
module.exports.updateStandings = updateStandings;
module.exports.remove = remove;
module.exports.adjustPairings = adjustPairings;


async function need_export(rounds_uuid) {
  // Dentro de uma transação, exporta só depois do commit (ver db/transaction.js).
  if (afterCommit("round:".concat(rounds_uuid), () => need_export(rounds_uuid))) return;
  let round_request = await get(null, rounds_uuid);
  if (round_request.ok === 1) {
    ipcMain.emit("controller.tournaments.need_export", round_request.round.tournament_uuid);
  }
}
async function create(event, tournament_uuid, round){
  try {
      let resultadoCreate = await Rounds.create({
        number: round.number,
        tournamentUuid: tournament_uuid
      })
      return {ok:1,error:0,data:{uuid:resultadoCreate.uuid}};
    } catch (error) {
        console.error(error);
    }
}
async function Import(event, tournament_uuid, round) {
  try {
    let resultadoCreate = await Rounds.create({
      uuid: (round.uuid) ? round.uuid : uuid(),
      number: round.number,
      tournamentUuid: tournament_uuid
    })
    return { ok: 1, error: 0, data: { uuid: resultadoCreate.uuid } };
  } catch (error) {
    console.error(error);
  }
}

async function listAll() {
  try {
    let rounds = await Rounds.findAll();
    let rounds_return = [];
    let i = 0;
    for(let round of rounds){
      let round_return = {
        uuid: round.uuid,
        number: round.number,
        tournament_uuid: round.tournamentUuid,
      };

      rounds_return[i++] = round_return;
    }
    return {ok:1,error:0,rounds:rounds_return};
  } catch (error) {
      console.error(error);
  }
}

async function listFromTournament(event,tournament_uuid) {
  try {
    let rounds = await Rounds.findAll({
      where: {
        tournamentUuid: tournament_uuid
      }
    });
    let rounds_return = [];
    let i = 0;
    for(let round of rounds){
      let round_return = {
        uuid: round.uuid,
        number: round.number,
        tournament_uuid: round.tournamentUuid,
      };

      rounds_return[i++] = round_return;
    }
    return {ok:1,error:0,rounds:rounds_return};
  } catch (error) {
      console.error(error);
  }
}


async function get(e,uuid) {
  try {
    let round = await Rounds.findOne({
      where:{
        uuid: uuid
      },
      include:[
        {
          model: Tournaments,
          as: 'tournament',
          include:[
            {
              model: Categories,
              as: 'categories'
            }
          ]
        },
      ]
    });

    if(round){
      return { ok: 1, error: 0, round: await RoundDTO.convertToExport(round) };
    }

    return { ok: 0, error: 1, message: "Rodada não encontrada" }

  } catch (error) {
      console.error(error);
  }
}

async function getByNumber(e,tournament_uuid,number) {
  try {
    let round = await Rounds.findOne({
      where: {
        tournamentUuid:tournament_uuid,
        number:number
      }
    });

    if(round){
      let round_return = {
        uuid: round.uuid,
        number: round.number,
        tournament_uuid: round.tournamentUuid,
      };

      return {ok:1,error:0,round:round_return};
    }
    return {ok:0,error:1,message:"Rodada não encontrada"}
  } catch (error) {
      console.error(error);
  }
}

async function update(e,round){
  try {
      let resultado = await Rounds.update({
          number: round.number,
      },{
        where:{
          uuid: round.uuid
        }
      })
      need_export(round.uuid);
      return {ok:1,error:0};
    } catch (error) {
        console.error(error);
    }

}

async function remove(e, uuid) {
  try {
    let round = await Rounds.findByPk(uuid);

    if (round) {
      await Rounds.destroy({
        where: {
          uuid: uuid
        }
      });
      return { ok: 1, error: 0 };
    } else {
      return { ok: 0, error: 1, message: "Rodada não encontrada" };
    }

  } catch (error) {
    console.error(error);
  }
}
async function removeByTournament(e, tournament_uuid) {
  try {
    await Rounds.destroy({
      where: {
        tournamentUuid: tournament_uuid
      }
    });
    return { ok: 1, error: 0 };

  } catch (error) {
    console.error(error);
  }
}


async function getLastRound(e,tournament_uuid) {
  try {
    let round = await Rounds.findOne({
      where: {
        tournamentUuid: tournament_uuid
      },
      order:[
        ["number","DESC"],
      ],
      include:[
        {
          model: Tournaments,
          as: "tournament"
        }
      ]
    });

    if (round){

      return { ok: 1, error: 0, round: await RoundDTO.convertToExport(round) };
    }else{
      return { ok: 0, error: 1, message: "Rodada não encontrada -" };
    }
  } catch (error) {
      console.error(error);
  }
}

async function getRoundsCount(e,tournament_uuid) {
  try {
    let count = await Rounds.count({
      where: {
        tournamentUuid: tournament_uuid
      }
    });


    return {ok:1,error:0,count:count};
  } catch (error) {
      console.error(error);
  }
}

async function generateRound(e,tournament_uuid){
  // Qualquer exceção aqui fazia o ipcRenderer.invoke rejeitar e a tela ficava
  // carregando para sempre. Sempre devolvemos {ok, message}.
  try {
    let retorno_tournament = await TournamentsController.get(e,tournament_uuid);
    if(!retorno_tournament || retorno_tournament.ok !== 1){
      return { ok: 0, error: 1, message: (retorno_tournament && retorno_tournament.message) ? retorno_tournament.message : "Torneio não encontrado." };
    }
    let tournament = retorno_tournament.tournament;

    let retorno_players = await PlayersController.listFromTournament(e,tournament_uuid);
    if(!retorno_players || retorno_players.ok !== 1){
      return { ok: 0, error: 1, message: "Não foi possível carregar os jogadores do torneio." };
    }
    if(retorno_players.players.length < 2){
      return { ok: 0, error: 1, message: "É necessário ter pelo menos 2 jogadores cadastrados para emparceirar." };
    }

    if (tournament.tournament_type !== "SWISS" && tournament.tournament_type !== "SCHURING") {
      return { ok: 0, error: 1, message: "Tipo de torneio não suportado para emparceiramento." };
    }
    if (tournament.tournament_type === "SWISS") {
      // Conferido antes da 1ª rodada (planejamento). Depois, partidas por W.O.
      // não contam como jogadas e podem permitir rodadas além desse limite; se o
      // emparceiramento travar, a mensagem de generateAnotherRoundSwiss explica.
      let rounds_count = await getRoundsCount(null, tournament_uuid);
      if (rounds_count && rounds_count.ok === 1 && rounds_count.count === 0) {
        let rounds_problem = swissRules.roundsNumberProblem(tournament.rounds_number, retorno_players.players.length);
        if (rounds_problem) return { ok: 0, error: 1, message: rounds_problem };
      }
    }
    let color_draw = null;
    let acceleration_info = null;
    // Rodada, emparceiramentos e classificação são gravados juntos: se algo
    // falhar no meio, nada fica gravado (no Schüring, nenhuma das rodadas).
    let generated = await withTransaction(async () => {
      // 1ª rodada do suíço: os números iniciais (cabeças de chave) passam a
      // seguir a ordenação do torneio (ex.: rating). Antes ficavam na ordem de
      // inscrição se o árbitro não clicasse em "Reordenar Jogadores". No Schüring
      // a ordem dos números é a do sorteio/inscrição feita pelo árbitro: não muda.
      let first_round_check = await getRoundsCount(null, tournament_uuid);
      if (!first_round_check || first_round_check.ok !== 1) {
        return { ok: 0, error: 1, message: "Não foi possível verificar as rodadas do torneio." };
      }
      if (first_round_check.count === 0 && tournament.tournament_type === "SWISS") {
        let reorder = await PlayersController.reorderPlayers(null, tournament_uuid);
        if (!reorder || reorder.ok !== 1) {
          return { ok: 0, error: 1, message: (reorder && reorder.message) ? reorder.message : "Não foi possível ordenar os jogadores antes da 1ª rodada." };
        }
        // Cor do nº 1 por sorteio: sorteada agora e gravada, porque o Sistema
        // Holandês usa a cor inicial também nas rodadas seguintes.
        if (tournament.tournament_type === "SWISS" && tournament.initial_color === "RANDOM") {
          tournament.initial_color = (crypto.randomInt(2) === 0) ? "WHITE" : "BLACK";
          await Tournaments.update({ initial_color: tournament.initial_color }, { where: { uuid: tournament.uuid } });
          color_draw = "Sorteio da cor: o nº 1 começa de ".concat((tournament.initial_color === "WHITE") ? "Brancas" : "Negras").concat(" na 1ª rodada.");
        }
        // Suíço acelerado: o grupo de cima (GA) é definido agora, com todos os
        // inscritos; quem se inscrever depois recebe o próximo número e fica no GB.
        if (baku.isBaku(tournament)) {
          tournament.acceleration_ga_size = baku.groupASize(retorno_players.players.length);
          tournament.acceleration_rounds = Number(tournament.rounds_number) || 0;
          await Tournaments.update({ acceleration_ga_size: tournament.acceleration_ga_size, acceleration_rounds: tournament.acceleration_rounds }, { where: { uuid: tournament.uuid } });
          acceleration_info = "Aceleração Baku: grupo de cima com os nºs 1 a ".concat(String(tournament.acceleration_ga_size)).concat(".");
        }
      }
      let result = (tournament.tournament_type === "SWISS")
        ? await generateRoundSwiss(tournament)
        : await generateSchuringTournament(tournament);
      return (result) ? result : { ok: 0, error: 1, message: "Não foi possível emparceirar a rodada." };
    });
    let infos = [color_draw, acceleration_info].filter(Boolean);
    if (generated && generated.ok === 1 && infos.length > 0) generated.info = infos.join(" ");
    // Cópia de segurança do início da rodada (ver db/backup.js). Nunca falha o emparceiramento.
    if (generated && generated.ok === 1) {
      await backup.backupTournament(tournament, (tournament.tournament_type === "SWISS")
        ? "rodada-".concat(String(generated.data.number))
        : "torneio-emparceirado");
    }
    return generated;
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Erro ao emparceirar a rodada: ".concat((error && error.message) ? error.message : String(error)) };
  }
}

async function unPairRound(e, tournament_uuid, round_number) {
  // Antes de apagar, guarda uma cópia de segurança (ver db/backup.js).
  let tournament_request = await TournamentsController.get(null, tournament_uuid);
  if (tournament_request && tournament_request.ok === 1) {
    await backup.backupTournament(tournament_request.tournament, "antes-de-desfazer-rodada-".concat(String(round_number)));
  }
  // Apaga classificação, emparceiramentos e rodada(s) juntos.
  return withTransaction(() => unPairRoundSteps(tournament_uuid, round_number));
}

async function unPairRoundSteps(tournament_uuid, round_number) {
  let retorno_tournament = await TournamentsController.get(null, tournament_uuid);
  if (retorno_tournament.ok === 1) {
    let tournament = retorno_tournament.tournament;

    if(tournament.tournament_type === "SWISS"){
      let last_round_request = await getLastRound(null, tournament_uuid);
      if (last_round_request.ok === 1) {
        if (last_round_request.round.number === round_number) {
          let steps = [
            await StandingsController.removeByRound(null, last_round_request.round.uuid),
            await PairingsController.removeByRound(null, last_round_request.round.uuid),
            await remove(null, last_round_request.round.uuid),
          ];
          if (steps.some(step => !step || step.ok !== 1)) {
            return { ok: 0, error: 1, message: "Não foi possível desemparceirar a rodada. Nenhuma alteração foi mantida." };
          }


          ipcMain.emit("controller.tournaments.need_export", last_round_request.round.tournament_uuid);

          return { ok: 1, error: 0 }
        } else {
          return { ok: 0, error: 1, message: "Não é possível desemparceirar essa rodada. A rodada de número ".concat(String(round_number)).concat(" não é a mais recente.") }
        }
      } else {
        return { ok: 0, error: 1, message: last_round_request.message };
      }
    }else{
      let remove_standings_from_tournament_request = await StandingsController.removeByTournament(null,tournament.uuid);
      if (remove_standings_from_tournament_request.ok === 1) {
        let rounds_request = await listFromTournament(null,tournament.uuid);
        if(rounds_request.ok === 1){
          let rounds_uuid = [];
          for(let round of rounds_request.rounds){
            rounds_uuid[rounds_uuid.length] = round.uuid;
          }

          let remove_pairings_from_rounds_request = await PairingsController.removeByRounds(null, rounds_uuid);
          if (remove_pairings_from_rounds_request.ok === 1) {

            let remove_rounds_from_tournament_request = await removeByTournament(null, tournament.uuid);
            if (remove_rounds_from_tournament_request.ok === 1) {


              ipcMain.emit("controller.tournaments.need_export", tournament.uuid);
              return { ok: 1, error: 0 }
            }

          }
        }
      }
      return { ok: 0, error: 1, message: "Erro ainda desconhecido" };
    }

  }else{
    return { ok: 0, error: 1, message: "Torneio não encontrado"};
  }
}

// Ajuste manual do emparceiramento pelo árbitro, só na rodada mais recente do
// suíço: inverter as cores de uma mesa ou trocar dois jogadores de lugar (ver
// helpers/manual-pairing). Se a mudança quebrar alguma regra do suíço, nada é
// gravado e a resposta traz needs_confirmation e os avisos; com confirm = true
// a mudança é gravada mesmo assim (decisão do árbitro).
async function adjustPairings(e, tournament_uuid, round_number, action, confirm = false) {
  try {
    return await withTransaction(() => adjustPairingsSteps(tournament_uuid, Number(round_number), action, confirm === true));
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Erro ao ajustar o emparceiramento: ".concat((error && error.message) ? error.message : String(error)) };
  }
}

async function adjustPairingsSteps(tournament_uuid, round_number, action, confirm) {
  let tournament_request = await TournamentsController.get(null, tournament_uuid);
  if (!tournament_request || tournament_request.ok !== 1) {
    return { ok: 0, error: 1, message: "Torneio não encontrado." };
  }
  let tournament = tournament_request.tournament;
  if (tournament.tournament_type !== "SWISS") {
    return { ok: 0, error: 1, message: "O ajuste manual do emparceiramento é só para o sistema suíço." };
  }
  let last_round = await getLastRound(null, tournament_uuid);
  if (!last_round || last_round.ok !== 1 || Number(last_round.round.number) !== round_number) {
    return { ok: 0, error: 1, message: "Só é possível ajustar o emparceiramento da rodada mais recente." };
  }
  let round_uuid = last_round.round.uuid;

  let players_request = await PlayersController.listFromTournament(null, tournament_uuid);
  if (!players_request || players_request.ok !== 1) {
    return { ok: 0, error: 1, message: "Não foi possível carregar os jogadores do torneio." };
  }
  let names = new Map(players_request.players.map(p => [p.uuid, p.name]));

  let boards = (await Pairings.findAll({ where: { roundUuid: round_uuid }, order: [["number", "ASC"]] }))
    .map(p => p.get({ plain: true }));
  let applied = manualPairing.applyAction(boards, action, names);
  if (applied.ok !== 1) return { ok: 0, error: 1, message: applied.message };

  let history = new Map(players_request.players.map(p => [p.uuid, []]));
  if (round_number > 1) {
    let pairings_request = await PairingsController.listForTiebreaks(tournament_uuid, round_number - 1);
    if (!pairings_request || pairings_request.ok !== 1) {
      return { ok: 0, error: 1, message: "Não foi possível carregar os emparceiramentos anteriores." };
    }
    history = unplayedRounds.buildHistory(pairings_request.pairings, players_request.players.map(p => p.uuid), round_number - 1);
  }
  let color_exempt = manualPairing.colorExemptUuids(history, round_number, tournament.rounds_number, tournament.fide_color_exception === true);
  let warnings = manualPairing.warnings(applied.changed, history, names, color_exempt);
  if (warnings.length > 0 && !confirm) {
    return { ok: 0, error: 0, needs_confirmation: 1, warnings: warnings };
  }

  for (let board of applied.changed) {
    await Pairings.update({
      player_a_uuid: board.player_a_uuid,
      player_a_result: board.player_a_result,
      player_a_wo: board.player_a_wo,
      player_b_uuid: board.player_b_uuid,
      player_b_result: board.player_b_result,
      player_b_wo: board.player_b_wo,
      bye_type: board.bye_type,
    }, { where: { uuid: board.uuid } });
  }

  // O bye muda de dono (ou vira ausência): a classificação da rodada é recalculada.
  let standings_request = await updateStandings(null, round_uuid);
  if (!standings_request || standings_request.ok !== 1) {
    return { ok: 0, error: 1, message: "Não foi possível recalcular a classificação; o emparceiramento não foi alterado." };
  }
  need_export(round_uuid);
  return { ok: 1, error: 0, warnings: warnings };
}

async function generateRoundSwiss(tournament){
  let rounds_count = await getRoundsCount(null,tournament.uuid);
  if(rounds_count.ok === 1){
    if(rounds_count.count > 0){
      let last_round = await getLastRound(null,tournament.uuid);


      if(last_round && last_round.ok === 1){
        // A tela já desabilita o botão, mas a regra precisa valer também aqui:
        // emparceirar com resultados pendentes usaria pontuações incompletas.
        let results_request = await PairingsController.isAllPairingsWithResult(null, last_round.round.uuid);
        if(!results_request || results_request.ok !== 1 || !results_request.result){
          return { ok: 0, error: 1, message: (results_request && results_request.message) ? results_request.message : "A rodada anterior ainda possui resultados pendentes." };
        }

        let standings_request = await updateStandings(null,last_round.round.uuid);
        if(!standings_request || standings_request.ok !== 1){
          return { ok: 0, error: 1, message: "Não foi possível atualizar a classificação da rodada anterior; o emparceiramento não foi feito." };
        }

        if(tournament.rounds_number > last_round.round.number){
          let bbp = await pairWithBbp(tournament, last_round.round.number + 1);
          if (!bbp.fallback) return bbp;
          return withFallbackWarning(await generateAnotherRoundSwiss(tournament, last_round), bbp.fallback);
        }else{
          return {ok:0,error:1,message:"O torneio conforme configuração não permite novas rodadas."};
        }
      }else{
        return {ok:0,error:1,message:"Houve um problema na requisição de geração de nova rodada."};
      }
    }else{
      let bbp = await pairWithBbp(tournament, 1);
      if (!bbp.fallback) return bbp;
      return withFallbackWarning(await generateFirstRoundSwiss(tournament), bbp.fallback);
    }
  }
  return {ok:0,error:1,message:"Erro desconhecido"};
}

async function generateFirstRoundSwiss(tournament){
  let pairings = [];
  let outs = [];
  let players = [];

  // Pelo número inicial (já ordenado pela ordenação do torneio em generateRound).
  let retorno_players = await PlayersController.listFromTournament(null, tournament.uuid, ["START_NUMBER", "ALPHABETICAL"]);
  if(retorno_players.ok === 1){

    for (let player of retorno_players.players) {
      await new Promise((res, rej) => {
        if (player.rounds_out[1]) {
          if (!player.rounds_out[1].status) {
            outs[outs.length] = player;
          } else {
            players[players.length] = player;
          }
        } else {
          players[players.length] = player;
        }
        res(true);
      })
    }




    // Grupos de pontuação da 1ª rodada: um só ou, no suíço acelerado, o grupo
    // de cima (GA, com pontos virtuais) e o de baixo. Se o GA ficar ímpar
    // (jogador ausente), o último dele desce para o outro grupo.
    let groups = [players];
    if (baku.isBaku(tournament) && baku.virtualPoints(1, baku.scheduleRounds(tournament)) > 0) {
      let group_a = players.filter(p => baku.inGroupA(p, tournament.acceleration_ga_size));
      let group_b = players.filter(p => !baku.inGroupA(p, tournament.acceleration_ga_size));
      if (group_a.length % 2 === 1) group_b.unshift(group_a.pop());
      groups = [group_a, group_b].filter(g => g.length > 0);
    }

    // Em cada grupo, a metade de cima enfrenta a de baixo (1×(n/2+1), 2×(n/2+2)...).
    // Cor (C.04.3): o de cima de cada mesa fica com a cor inicial do torneio se
    // o seu nº de emparceiramento (posição na lista de todos os inscritos,
    // como no bbpPairings) for ímpar.
    let initial_white = tournament.initial_color !== "BLACK";
    let pairing_number = new Map(retorno_players.players.map((p, i) => [p.uuid, i + 1]));
    let l = 0;
    let bye_player = null;
    for (let group of groups) {
      let half = Math.floor(group.length / 2);
      for (let k = 0; k < half; k++) {
        let top = group[k];
        let bottom = group[half + k];
        let top_white = (pairing_number.get(top.uuid) % 2 === 1) === initial_white;
        pairings[l++] = top_white ? [top, bottom] : [bottom, top];
      }
      if (group.length % 2 === 1) bye_player = group[group.length - 1];
    }
    if (bye_player) {
      pairings[l++] = [bye_player, null];
    }

    for(let out of outs){
      pairings[l++] = [out, null, true]
    }

    return saveSwissPairings(tournament,1,pairings);
  }
  return { ok: 0, error: 1, message: "Não foi possível carregar os jogadores do torneio." };
}


async function generateAnotherRoundSwiss(tournament, last_round) {
  const round_number = last_round.round.number + 1;

  let players = await PlayersController.listFromTournament(null, tournament.uuid);
  if (!players || players.ok !== 1) {
    return { ok: 0, error: 1, message: (players && players.message) ? players.message : "Não foi possível carregar os jogadores do torneio." };
  }

  // A biblioteca identifica os jogadores por "id". Antes era usado o número
  // inicial, que pode estar repetido (ex.: após excluir um jogador), o que
  // gerava jogador emparceirado contra ele mesmo. Usamos um id interno único.
  let players_to_send = [];
  let players_out = [];
  let id_by_uuid = {};

  for (let player of players.players) {
    let round_config = (player.rounds_out) ? player.rounds_out[round_number] : null;
    if (round_config && !round_config.status) {
      players_out.push(player);
      continue;
    }
    let id = players_to_send.length + 1;
    id_by_uuid[player.uuid] = id;
    players_to_send.push({
      id: id,
      player: player,
      score: 0,
      // Ranking inicial (nº inicial): define quem recebe o bye entre os empatados.
      rank: Number(player.start_number) || id,
      pairedUpDown: true,
      receivedBye: false,
      avoid: [],
      colors: []
    });
  }

  if (players_to_send.length < 2) {
    return { ok: 0, error: 1, message: "Não há jogadores suficientes ativos para emparceirar a rodada ".concat(String(round_number)).concat(".") };
  }

  let scores = [];
  for (let player_to_send of players_to_send) {
    let pairings = await PairingsController.listPlayerPairings(null, tournament.uuid, player_to_send.player.uuid);
    if (!pairings || pairings.ok !== 1) {
      return { ok: 0, error: 1, message: (pairings && pairings.message) ? pairings.message : "Não foi possível carregar os emparceiramentos anteriores." };
    }

    // Pontuação de emparceiramento (em meios pontos): pontos + virtuais da
    // aceleração, se houver (helpers/baku.helper.js).
    let virtual_points = (baku.isBaku(tournament) && baku.inGroupA(player_to_send.player, tournament.acceleration_ga_size))
      ? baku.virtualPoints(round_number, baku.scheduleRounds(tournament)) : 0;
    player_to_send.score = (pairings.points + virtual_points) * 2;
    if (!scores.includes(player_to_send.score)) {
      scores.push(player_to_send.score);
    }

    for (let player_pairing of pairings.player_pairings) {
      if (!player_pairing) continue;

      if (player_pairing.pairing.is_bye || !player_pairing.pairing.player_b_uuid) {
        // FIDE C.04.1 art. 4: não recebe outro bye quem já recebeu o bye do
        // emparceiramento (qualquer que seja o valor configurado) ou marcou os
        // pontos de uma vitória sem jogar. Ausências (rounds_out) também são
        // gravadas sem adversário: só contam quando valeram o ponto inteiro.
        // Dados antigos não têm bye_type: vale a regra dos pontos.
        if (player_pairing.pairing.bye_type === "PAB" || Number(player_pairing.pairing.player_a_result) >= 1) {
          player_to_send.receivedBye = true;
        }
        continue;
      }

      // Partida decidida por W.O. (regras FIDE, C.04.2 art. 3.4 e 3.5): não conta
      // como jogada. Os dois podem se enfrentar de novo e a cor dessa rodada não
      // entra no histórico de cores. Pelo C.04.1 art. 4, quem já marcou os pontos
      // de uma vitória sem jogar (vitória por W.O.) não recebe o bye.
      if (player_pairing.pairing.player_a_wo || player_pairing.pairing.player_b_wo) {
        let own_result = (player_pairing.place === "a") ? player_pairing.pairing.player_a_result : player_pairing.pairing.player_b_result;
        if (Number(own_result) >= 1) {
          player_to_send.receivedBye = true;
        }
        continue;
      }

      let opponent_uuid = (player_pairing.place === "a") ? player_pairing.pairing.player_b_uuid : player_pairing.pairing.player_a_uuid;
      let opponent_id = id_by_uuid[opponent_uuid];
      if (opponent_id && !player_to_send.avoid.includes(opponent_id)) {
        player_to_send.avoid.push(opponent_id);
      }
      player_to_send.colors.push((player_pairing.place === "a") ? "w" : "b");
    }
  }

  // Ordenação numérica (sort() sem comparador ordena como texto: 10 < 2).
  scores.sort((a, b) => a - b);

  let Swiss;
  try {
    ({ Swiss } = await import('tournament-pairings'));
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível carregar a biblioteca de emparceiramento suíço." };
  }

  // 1ª tentativa: só permite enfrentar grupos de pontuação adjacentes.
  // 2ª tentativa: sem essa restrição (as regras obrigatórias continuam valendo).
  let swiss_pairing = null;
  for (let restrict_score_groups of [true, false]) {
    swiss_pairing = pairSwiss(Swiss, buildSwissInput(players_to_send, scores, restrict_score_groups), round_number);
    if (swiss_pairing) break;
  }

  if (!swiss_pairing) {
    return noPairingResult(round_number);
  }

  let player_by_id = {};
  for (let player_to_send of players_to_send) {
    player_by_id[player_to_send.id] = player_to_send;
  }

  // Quem joga de Brancas é decidido aqui (a biblioteca podia dar a 3ª cor seguida).
  let colored_pairs = swiss_pairing.pairs.map(([id_a, id_b]) => swissRules.assignColors(player_by_id[id_a], player_by_id[id_b]).map(p => p.id));
  let problem = swissRules.checkRound(players_to_send, colored_pairs, swiss_pairing.bye);
  if (problem) {
    return { ok: 0, error: 1, message: "Emparceiramento recusado (".concat(problem).concat("). Nenhuma alteração foi feita.") };
  }

  let group_pairings = [];
  for (let [white_id, black_id] of colored_pairs) {
    let player_a = player_by_id[white_id];
    let player_b = player_by_id[black_id];
    let points = player_a.score + player_b.score;
    if (!group_pairings[points]) {
      group_pairings[points] = [];
    }
    group_pairings[points].push([player_a.player, player_b.player]);
  }
  let bye_pairings = (swiss_pairing.bye !== null) ? [[player_by_id[swiss_pairing.bye].player, null]] : [];

  let round_pairings = [];
  for (let group_pairing of group_pairings) {
    if (group_pairing) {
      for (let pairing of group_pairing) {
        round_pairings.push(pairing);
      }
    }
  }

  // Mesas com mais pontos primeiro; bye e ausentes no final.
  round_pairings = round_pairings.reverse();

  for (let bye_pairing of bye_pairings) {
    round_pairings.push(bye_pairing);
  }

  for (let pairing_out of players_out) {
    round_pairings.push([pairing_out, null, true]);
  }

  return saveSwissPairings(tournament, round_number, round_pairings);
}

function noPairingResult(round_number) {
  return {
    ok: 0,
    error: 1,
    message: "Não foi possível emparceirar a rodada ".concat(String(round_number))
      .concat(" sem quebrar as regras do suíço (sem revanche, no máximo um bye por jogador e nunca três vezes seguidas com a mesma cor).")
      .concat(" Com os jogadores e resultados atuais não há emparceiramento possível. Para encerrar o torneio aqui, edite-o e reduza o número de rodadas para ")
      .concat(String(round_number - 1)).concat(".")
  };
}

const FALLBACK_ENGINE = "Foi usado o emparceiramento alternativo do programa, que respeita as regras obrigatórias (sem revanche, um bye por jogador, sem 3 cores iguais seguidas) mas não é o Sistema Holandês da FIDE.";

// Junta ao resultado do emparceiramento alternativo o aviso de que o motor da
// FIDE não foi usado (antes isso só ia para o console e a tela mostrava "sucesso").
function withFallbackWarning(result, reason) {
  if (result && result.ok === 1) {
    result.warning = reason.concat(" ").concat(FALLBACK_ENGINE);
  }
  return result;
}

// Emparceira a rodada pelo bbpPairings (Sistema Holandês da FIDE, C.04.3).
// Devolve o resultado de saveSwissPairings, a mensagem de "sem emparceiramento
// possível", ou { fallback: motivo } quando o motor não está disponível (ex.:
// macOS) ou não pôde ser usado: nesse caso o emparceiramento próprio é usado e
// o motivo é mostrado ao árbitro.
async function pairWithBbp(tournament, round_number) {
  if (!bbpPairings.isAvailable()) {
    return { fallback: "O motor de emparceiramento da FIDE (bbpPairings) não está disponível neste sistema operacional." };
  }

  let players_request = await PlayersController.listFromTournament(null, tournament.uuid, tournament.ordering_sequence);
  if (!players_request || players_request.ok !== 1 || players_request.players.length < 2) {
    return { fallback: "Não foi possível preparar os jogadores para o motor da FIDE." };
  }

  // Nº de emparceiramento: o nº inicial; sem nº inicial, a ordem do torneio.
  let start_key = (player) => (Number(player.start_number) > 0) ? Number(player.start_number) : Infinity;
  let players = players_request.players
    .map((player, index) => ({ player, index }))
    .sort((a, b) => (start_key(a.player) - start_key(b.player)) || (a.index - b.index))
    .map(({ player }, i) => ({ id: i + 1, uuid: player.uuid, name: player.name, player: player }));

  let history = new Map();
  if (round_number > 1) {
    let pairings_request = await PairingsController.listForTiebreaks(tournament.uuid, round_number - 1);
    if (!pairings_request || pairings_request.ok !== 1) {
      return { fallback: "Não foi possível preparar o histórico das rodadas para o motor da FIDE." };
    }
    history = unplayedRounds.buildHistory(pairings_request.pairings, players.map(p => p.uuid), round_number - 1);
  }

  // Ausentes na rodada (marcados na tela de jogadores) não são emparceirados.
  let absent = new Map();
  for (let p of players) {
    let round_config = (p.player.rounds_out) ? p.player.rounds_out[round_number] : null;
    if (round_config && !round_config.status) absent.set(p.uuid, requestedBye.pointsAtPairing(tournament, p.player.rounds_out, round_number));
  }
  if (players.length - absent.size < 2) {
    return { fallback: "Há menos de 2 jogadores presentes nesta rodada." };
  }

  let result = await bbpPairings.pair({
    name: tournament.name,
    rounds_number: tournament.rounds_number,
    bye_points: byePoints(tournament),
    players: players,
    history: history,
    next_round: round_number,
    absent: absent,
    initial_color: tournament.initial_color,
    acceleration: baku.accelerationTable(tournament, players.map(p => p.player), round_number),
  });
  if (result.ok !== 1) {
    if (result.reason === 'no_pairing') return noPairingResult(round_number);
    console.warn("bbpPairings: ".concat(result.message || result.reason).concat(" (usando o emparceiramento próprio)"));
    return { fallback: (result.reason === 'unavailable')
      ? "O motor de emparceiramento da FIDE (bbpPairings) não está disponível neste sistema operacional."
      : "O motor de emparceiramento da FIDE (bbpPairings) falhou (".concat(result.message || result.reason).concat(")."
      ) };
  }

  // As regras obrigatórias valem também para o motor da FIDE. O Sistema Holandês
  // permite, só na última rodada e só para os líderes, repetir a cor; o programa
  // só aceita isso se o torneio ligou a opção (fide_color_exception). Sem ela,
  // usa o emparceiramento próprio nesse caso.
  let rules_players = players.filter(p => !absent.has(p.uuid)).map(p => rulesPlayer(p, history, players));
  let color_exempt = swissRules.colorExemptIds(rules_players, round_number, tournament.rounds_number, tournament.fide_color_exception === true);
  let problem = swissRules.checkRound(rules_players, result.pairs, result.bye, { colorExempt: color_exempt });
  if (problem) {
    console.warn("bbpPairings: emparceiramento recusado (".concat(problem).concat("); usando o emparceiramento próprio."));
    let last_round_colors = problem.startsWith("cor") && Number(round_number) === Number(tournament.rounds_number) && tournament.fide_color_exception !== true;
    return { fallback: (last_round_colors)
      ? "Nesta última rodada o Sistema Holandês usaria a exceção de cor da FIDE (um líder repetiria a cor para que os líderes joguem entre si), mas essa exceção está desligada no torneio. Para seguir a FIDE à risca, desfaça a rodada, ligue a opção \"Última rodada: seguir a exceção de cor da FIDE para os líderes\" na edição do torneio e emparceire de novo."
      : "O emparceiramento do motor da FIDE foi recusado pela conferência das regras obrigatórias (".concat(problem).concat(")."
      ) };
  }

  let by_id = new Map(players.map(p => [p.id, p.player]));
  let round_pairings = result.pairs.map(([white, black]) => [by_id.get(white), by_id.get(black)]);
  if (result.bye !== null) round_pairings.push([by_id.get(result.bye), null]);
  for (let p of players) {
    if (absent.has(p.uuid)) round_pairings.push([p.player, null, true]);
  }
  return saveSwissPairings(tournament, round_number, round_pairings);
}

// Dados das regras obrigatórias (helpers/swiss-rules) a partir do histórico.
function rulesPlayer(p, history, players) {
  let id_by_uuid = new Map(players.map(other => [other.uuid, other.id]));
  let rounds = (history.get(p.uuid) || []).filter(Boolean);
  let played = rounds.filter(entry => entry.type === unplayedRounds.TYPE.PLAYED);
  return {
    id: p.id,
    score: rounds.reduce((sum, entry) => sum + (Number(entry.points) || 0), 0),
    rank: p.id,
    // Mesmo critério de generateAnotherRoundSwiss: bye do emparceiramento, ou
    // os pontos de uma vitória sem jogar (W.O. ou ausência valendo 1).
    receivedBye: rounds.some(entry => entry.type === unplayedRounds.TYPE.PAB || (entry.type === unplayedRounds.TYPE.FORFEIT_WIN && Number(entry.points) >= 1)),
    avoid: played.map(entry => id_by_uuid.get(entry.opponent_uuid)).filter(Boolean),
    colors: played.map(entry => entry.color),
  };
}

// Emparceira a rodada respeitando as regras obrigatórias (helpers/swiss-rules).
// Devolve { pairs: [[id, id], ...], bye: id ou null } ou null se não houver
// emparceiramento possível.
//
// Com número ímpar de jogadores o bye é escolhido aqui, não pela biblioteca
// (para ela "já recebeu bye" é só uma preferência): vai para o jogador de
// menor pontuação e, entre eles, o de pior ranking, desde que ainda não tenha
// recebido bye e que os demais possam ser todos emparceirados.
function pairSwiss(Swiss, input, round_number) {
  if (input.length % 2 === 0) {
    let pairs = matchAll(Swiss, input, round_number);
    return pairs ? { pairs: pairs, bye: null } : null;
  }
  let candidates = input.filter(player => !player.receivedBye)
    .sort((a, b) => (a.score - b.score) || (b.rank - a.rank));
  for (let candidate of candidates) {
    let pairs = matchAll(Swiss, input.filter(player => player.id !== candidate.id), round_number);
    if (pairs) return { pairs: pairs, bye: candidate.id };
  }
  return null;
}

// Emparceira todos (quantidade par) sem bye. A biblioteca embaralha os
// jogadores, então o resultado é conferido e há novas tentativas.
function matchAll(Swiss, players, round_number) {
  if (players.length === 0) return [];
  // Jogador sem nenhum adversário possível: não há como emparceirar todos (e a
  // biblioteca lançava exceção nesse caso).
  if (players.some(player => !players.some(other => other.id !== player.id && swissRules.canMeet(player, other)))) {
    return null;
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    let result;
    try {
      // Cópias: a biblioteca altera os objetos recebidos.
      result = Swiss(players.map(player => ({ ...player, avoid: [...player.avoid], colors: [...player.colors] })), round_number, false, true);
    } catch (error) {
      console.error(error);
      continue;
    }
    let pairs = toPairs(result, players);
    if (pairs) return pairs;
  }
  return null;
}

// Converte o resultado da biblioteca em pares, recusando bye, jogador repetido
// ou faltando e confrontos proibidos.
function toPairs(result, players) {
  if (!Array.isArray(result)) return null;
  let by_id = new Map(players.map(player => [player.id, player]));
  let seen = new Set();
  let pairs = [];
  for (let match of result) {
    let a = by_id.get(match.player1);
    let b = by_id.get(match.player2);
    if (!a || !b || a === b || seen.has(a.id) || seen.has(b.id) || !swissRules.canMeet(a, b)) return null;
    seen.add(a.id);
    seen.add(b.id);
    pairs.push([a.id, b.id]);
  }
  return (seen.size === players.length) ? pairs : null;
}

// Entrada da biblioteca. avoid recebe, além dos adversários já enfrentados,
// quem não pode ser enfrentado pela regra de cores e, na 1ª tentativa, quem
// está em grupo de pontuação não adjacente.
function buildSwissInput(players_to_send, scores, restrict_score_groups) {
  return players_to_send.map((player) => {
    let avoid = [...player.avoid];
    let index = scores.indexOf(player.score);
    let able_scores = [
      scores[Math.max(index - 1, 0)],
      scores[index],
      scores[Math.min(index + 1, scores.length - 1)],
    ];
    for (let other of players_to_send) {
      if (other.id === player.id || avoid.includes(other.id)) continue;
      if (!swissRules.canMeet(player, other) || (restrict_score_groups && !able_scores.includes(other.score))) {
        avoid.push(other.id);
      }
    }
    return {
      id: player.id,
      score: player.score,
      rank: player.rank,
      pairedUpDown: player.pairedUpDown,
      receivedBye: player.receivedBye,
      avoid: avoid,
      colors: [...player.colors]
    };
  });
}

// Cria a rodada e seus emparceiramentos. Roda dentro da transação de
// generateRound: se devolver ok 0, nada do que foi gravado é mantido.
// build_request(pairing, table_number) devolve o objeto enviado ao PairingsController.create.
async function saveRoundPairings(tournament, number, pairings, build_request, pairing_tournament = null) {
  let round_check = await getByNumber(null, tournament.uuid, number);
  if (!round_check) {
    // getByNumber devolve undefined quando a consulta falha: não dá para saber se a rodada existe.
    return { ok: 0, error: 1, message: "Não foi possível verificar se a rodada ".concat(String(number)).concat(" já existe.") };
  }
  if (round_check.ok === 1) {
    return { ok: 0, error: 1, message: "A rodada ".concat(String(number)).concat(" já foi emparceirada.") };
  }

  let round_create = await create(null, tournament.uuid, { number: number });
  if (!round_create || round_create.ok !== 1) {
    return { ok: 0, error: 1, message: "Não foi possível criar a rodada ".concat(String(number)).concat(".") };
  }
  let round_uuid = round_create.data.uuid;

  try {
    let table_number = 1;
    for (let pairing of pairings) {
      let pairing_create = await PairingsController.create(null, round_uuid, build_request(pairing, table_number++), pairing_tournament);
      if (!pairing_create || pairing_create.ok !== 1) {
        throw new Error("falha ao gravar o emparceiramento da mesa ".concat(String(table_number - 1)));
      }
    }

    let standings_request = await updateStandings(null, round_uuid);
    if (!standings_request || standings_request.ok !== 1) {
      throw new Error("falha ao calcular a classificação");
    }
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível gravar a rodada ".concat(String(number)).concat(": ").concat(error.message).concat(". Nenhuma alteração foi mantida.") };
  }

  need_export(round_uuid);
  return { ok: 1, error: 0, data: { number: number, uuid: round_uuid } };
}

// Pontos do bye do emparceiramento configurados no torneio (padrão 1).
function byePoints(tournament) {
  let points = Number(tournament.bye_points);
  return (tournament.bye_points === null || tournament.bye_points === undefined || !Number.isFinite(points)) ? 1 : points;
}

async function saveSwissPairings(tournament, number, pairings) {
  return saveRoundPairings(tournament, number, pairings, (pairing, table_number) => {
    if (pairing.length === 3) {
      // Jogador ausente na rodada: recebe os pontos configurados em rounds_out,
      // dentro do regulamento do bye pedido (helpers/requested-bye.helper.js).
      return {
        number: table_number,
        player_a_uuid: pairing[0].uuid,
        player_b_uuid: null,
        have_result: true,
        player_a_result: requestedBye.pointsAtPairing(tournament, pairing[0].rounds_out, number),
        bye_type: "ABSENT",
      };
    }
    if (!pairing[1]) {
      // Bye do emparceiramento (número ímpar de jogadores).
      return {
        number: table_number,
        player_a_uuid: pairing[0].uuid,
        player_b_uuid: null,
        have_result: true,
        player_a_result: byePoints(tournament),
        bye_type: "PAB",
      };
    }
    return {
      number: table_number,
      player_a_uuid: pairing[0].uuid,
      player_b_uuid: pairing[1].uuid,
    };
  });
}

async function generateSchuringTournament(tournament){
  let players_request = await PlayersController.listFromTournament(null, tournament.uuid, ["START_NUMBER", "ALPHABETICAL"]);
  if(!players_request || players_request.ok !== 1){
    return { ok: 0, error: 1, message: "Não foi possível carregar os jogadores do torneio." };
  }

  let players = [...players_request.players];
  let robinjs_rounds = bergerRounds(players, { double: tournament.double_round_robin === true });

  // No Schüring todas as rodadas são geradas de uma vez, na mesma transação:
  // se uma falhar, as anteriores também são desfeitas.
  let round_number = 1;
  let last_result = null;
  for (let robinjs_round of robinjs_rounds){
    let pairings = [];
    let bye_pairing = null;
    for (let robinjs_pairing of robinjs_round) {
      if (robinjs_pairing.length === 1) {
        bye_pairing = [robinjs_pairing[0]];
      }else{
        pairings.push(robinjs_pairing);
      }
    }
    if (bye_pairing){
      pairings.push(bye_pairing);
    }

    last_result = await saveSchuringPairings(tournament, round_number, pairings);
    if (!last_result || last_result.ok !== 1) {
      return (last_result) ? last_result : { ok: 0, error: 1, message: "Não foi possível emparceirar o torneio." };
    }
    round_number++;
  }

  if (!last_result) {
    return { ok: 0, error: 1, message: "Não há rodadas a gerar para este torneio." };
  }
  return { ok: 1, error: 0, data: last_result.data };
}

async function saveSchuringPairings(tournament, number, pairings) {
  return saveRoundPairings(tournament, number, pairings, (pairing, table_number) => ({
    number: table_number,
    player_a_uuid: pairing[0].uuid,
    player_b_uuid: (pairing[1]) ? pairing[1].uuid : null,
  }), tournament);
}

async function canGenerateNewRound(e, tournament_uuid){
  let tournament_request = await TournamentsController.get(null,tournament_uuid)
  if(tournament_request.ok === 1){
    let tournament = tournament_request.tournament;
    let get_last_round = await getLastRound(null,tournament_uuid);
    if(get_last_round.ok === 1){
      let last_round = get_last_round.round;
      if(tournament.tournament_type === "SWISS"){
        if(tournament.rounds_number === last_round.number){
          return {ok:1,error:0,result:false,message:"Última rodada, não é possível gerar nova rodada"}
        }else{
          let get_is_all_pairings_with_result = await PairingsController.isAllPairingsWithResult(null,last_round.uuid);
          if(get_is_all_pairings_with_result.ok === 1){
            if(get_is_all_pairings_with_result.result){
              return {ok:1,error:0,result:true}
            }else{
              return {ok:1,error:0,result:false,message:get_is_all_pairings_with_result.message}
            }
          }
        }
      }else{
        return { ok: 1, error: 0, result: false, message: "O torneio já foi emparceirado." }
      }
    }else{
      if (tournament.tournament_type === "SCHURING") {
        return { ok: 1, error: 0, result: true }
      }
      return { ok: 0, error: 1, message: get_last_round.message }
    }
  }else{
    return { ok: 0, error: 1, message: tournament_request.message }
  }
  return {ok:0,error:1,message:"Erro inesperado"}
}

async function updateStandingsFromTournament(e, tournament_uuid, from_number, limit_number = null){
  return withTransaction(async () => {
  let first_round_request = await getByNumber(null, tournament_uuid, from_number);
  if(first_round_request.ok === 1){
    let update_standings_request = await updateStandings(null,first_round_request.round.uuid, limit_number);
    if (!update_standings_request || update_standings_request.ok !== 1) return update_standings_request;
    return { ok: 1, error: 0 };
  }
  return {ok:0,error:1,message:"Não há rodadas"};
  });
}

async function updateStandings(e,round_uuid, limit_number = null){
  // A classificação da rodada é apagada e recalculada: numa transação, uma
  // falha no meio não deixa a rodada sem classificação.
  return withTransaction(() => updateStandingsSteps(round_uuid, limit_number));
}

async function updateStandingsSteps(round_uuid, limit_number = null){
  if(round_uuid){
    let round_request = await get(null,round_uuid);
    if(round_request.ok === 1){
      let round = round_request.round;
      let tournament = round.tournament;


      let remove_by_round_request = await StandingsController.removeByRound(null,round.uuid);
      if(remove_by_round_request.ok === 1){

        let all_players_request = await PlayersController.listByTournament(null,tournament.uuid);
        if(all_players_request.ok === 1){
          for(let player of all_players_request.players){
            await generateStandingPoints(null,tournament,round,player);
          }
          await generateStandingTiebreaks(null, tournament, round);
          await orderPlayersTournament(null, tournament, round);
          await orderPlayersCategories(null, tournament, round);
        }
      }

      if(limit_number){
        if(round.number < limit_number){
          let last_round_request = await getLastRound(null, tournament.uuid);
          if (last_round_request.ok === 1) {
            if (last_round_request.round.uuid !== round.uuid) {
              let next_round_request = await getByNumber(null, tournament.uuid, round.number + 1);
              if (next_round_request.ok === 1) {
                return await updateStandings(null, next_round_request.round.uuid);
              }
            }
          }
        }
      }else{
        let last_round_request = await getLastRound(null, tournament.uuid);
        if (last_round_request.ok === 1) {
          if (last_round_request.round.uuid !== round.uuid) {
            let next_round_request = await getByNumber(null, tournament.uuid, round.number + 1);
            if (next_round_request.ok === 1) {
              return await updateStandings(null, next_round_request.round.uuid);
            }
          }
        }
      }
      return {ok:1,error:0};
    }
  }
  return {ok:0,error:1,message:"Rodada não encontrada."}
}

async function generateStandingPoints(e, tournament, round, player) {
  if(tournament && round && player){
    let standing = {
      round_number: round.number,
      place: 0,
      category_place: 0,
      points: 0,
      tiebreaks: [],
      tournament_uuid: tournament.uuid,
      round_uuid: round.uuid,
      player_uuid: player.uuid,
      category_uuid: player.category_uuid
    };


    let pairings_return = await PairingsController.listPlayerPairings(null, tournament.uuid, player.uuid, round.number);
    if (pairings_return.ok === 1) {
      for (let player_pairing of pairings_return.player_pairings) {
        if (player_pairing) {
          if (player_pairing.pairing.have_result) {
            if (player_pairing.place === "a") {
              if (!player_pairing.pairing.player_a_wo) {
                standing.points = standing.points + player_pairing.pairing.player_a_result;
              }
            } else {
              if (!player_pairing.pairing.player_b_wo) {
                standing.points = standing.points + player_pairing.pairing.player_b_result;
              }
            }
          }
        }
      }



      await StandingsController.create(null, standing);
    }
  }
}

async function generateStandingTiebreaks(e, tournament, round) {
  let standings_request = await StandingsController.listFromRound(null, tournament.uuid, round.uuid);
  if (standings_request.ok === 1) {
    let standings = standings_request.standings;
    // Calculado uma vez por rodada (antes eram várias consultas por jogador).
    let context = await TiebreaksController.createContext(tournament, round, standings);
    for (let standing of standings) {
      standing.tiebreaks = await TiebreaksController.generateTiebreaks(standing, context);
      await StandingsController.update(null, standing);
    }
  }

}

async function orderPlayersTournament(e, tournament, round) {
  let standings_request = await StandingsController.listFromRound(null,tournament.uuid,round.uuid);
  if(standings_request.ok === 1){
    await assignPlaces(standings_request.standings, "place");
  }

}
async function orderPlayersCategories(e, tournament, round) {
  for (let category of tournament.categories){
    let standings_request = await StandingsController.listFromCategory(null, tournament.uuid, category.uuid, round.uuid);
    if (standings_request.ok === 1) {
      await assignPlaces(standings_request.standings, "category_place");
    }
  }
}

// Ordena e grava a colocação. Quem tem a mesma pontuação e os mesmos valores
// em todos os desempates divide a colocação (ex.: 1, 2, 2, 4): antes cada um
// recebia um número diferente, como se os desempates os tivessem separado.
// Entre os empatados, a lista segue o número inicial.
async function assignPlaces(standings, field) {
  let startNumber = (standing) => Number(standing.player && standing.player.start_number) || Infinity;
  standings.sort((a, b) => sortFunction(a, b) || (startNumber(a) - startNumber(b)));
  for (let i = 0; i < standings.length; i++) {
    let standing = standings[i];
    standing[field] = (i > 0 && sortFunction(standings[i - 1], standing) === 0) ? standings[i - 1][field] : i + 1;
    await StandingsController.update(null, standing);
  }
}

function sortFunction(a,b){
  if(a.points > b.points){
    return -1
  }else if(a.points < b.points){
    return 1
  }else{
    if(a.tiebreaks.length === b.tiebreaks.length){
      for(let i = 0; i < a.tiebreaks.length; i++){
        let a_tiebreak = a.tiebreaks[i];
        let b_tiebreak = b.tiebreaks[i];
        if (a_tiebreak.value_order > b_tiebreak.value_order){
          return -1
        } else if(a_tiebreak.value_order < b_tiebreak.value_order){
          return 1
        }
      }
    }
    return 0
  }
}
