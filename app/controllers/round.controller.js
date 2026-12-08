const database = require('../db/db');
const Rounds = require('../models/round.model');
const { ipcMain } = require('electron');
const { afterCommit, withTransaction } = require('../db/transaction');
const { uuid } = require('uuidv4');

const PlayersController = require('../controllers/player.controller');
const PairingsController = require('../controllers/pairing.controller');
const TournamentsController = require('../controllers/tournament.controller');
const StandingsController = require('../controllers/standing.controller');
const TiebreaksController = require('../controllers/tiebreak.controller');

const dateHelper = require("../helpers/date.helper");
const RoundDTO = require("../dto/round.dto");
const Tournaments = require('../models/tournament.model');
const Categories = require('../models/category.basic.model');

// Tabelas de Berger da FIDE (C.05). A robin-js não as seguia.
const { bergerRounds } = require('../helpers/berger.helper');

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
      // console.log(resultadoCreate);
      return {ok:1,error:0,data:{uuid:resultadoCreate.uuid}};
    } catch (error) {
        console.log(error);
    }
}
async function Import(event, tournament_uuid, round) {
  try {
    let resultadoCreate = await Rounds.create({
      uuid: (round.uuid) ? round.uuid : uuid(),
      number: round.number,
      tournamentUuid: tournament_uuid
    })
    // console.log(resultadoCreate);
    return { ok: 1, error: 0, data: { uuid: resultadoCreate.uuid } };
  } catch (error) {
    console.log(error);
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
      console.log(error);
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
      console.log(error);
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
    // console.log(round);

  } catch (error) {
      console.log(error);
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
      console.log(error);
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
    // console.log(resultado);
      need_export(round.uuid);
      return {ok:1,error:0};
    } catch (error) {
        console.log(error);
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
    console.log(error);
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
    console.log(error);
  }
}


async function getLastRound(e,tournament_uuid) {
  try {
    // console.log("getLastRound")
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
      // console.log(round)
      // console.log("-")
      // console.log(await RoundDTO.convertToExport(round))

      return { ok: 1, error: 0, round: await RoundDTO.convertToExport(round) };
    }else{
      return { ok: 0, error: 1, message: "Rodada não encontrada -" };
    }
  } catch (error) {
      console.log(error);
  }
}

async function getRoundsCount(e,tournament_uuid) {
  try {
    let count = await Rounds.count({
      where: {
        tournamentUuid: tournament_uuid
      }
    });

    // console.log("Count: ".concat(String(count)));

    return {ok:1,error:0,count:count};
  } catch (error) {
      console.log(error);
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
    // Rodada, emparceiramentos e classificação são gravados juntos: se algo
    // falhar no meio, nada fica gravado (no Schüring, nenhuma das rodadas).
    return await withTransaction(async () => {
      let result = (tournament.tournament_type === "SWISS")
        ? await generateRoundSwiss(tournament)
        : await generateSchuringTournament(tournament);
      return (result) ? result : { ok: 0, error: 1, message: "Não foi possível emparceirar a rodada." };
    });
  } catch (error) {
    console.log(error);
    return { ok: 0, error: 1, message: "Erro ao emparceirar a rodada: ".concat((error && error.message) ? error.message : String(error)) };
  }
}

async function unPairRound(e, tournament_uuid, round_number) {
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

async function generateRoundSwiss(tournament){
  // console.log("generateRoundSwiss");
  let rounds_count = await getRoundsCount(null,tournament.uuid);
  if(rounds_count.ok === 1){
    if(rounds_count.count > 0){
      // console.log("Rounds count: ".concat(rounds_count.count))
      // console.log(tournament);
      let last_round = await getLastRound(null,tournament.uuid);

      // console.log(last_round)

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
          return await generateAnotherRoundSwiss(tournament, last_round);
        }else{
          return {ok:0,error:1,message:"O torneio conforme configuração não permite novas rodadas."};
        }
      }else{
        return {ok:0,error:1,message:"Houve um problema na requisição de geração de nova rodada."};
      }
    }else{
      return await generateFirstRoundSwiss(tournament);
    }
  }
  return {ok:0,error:1,message:"Erro desconhecido"};
}

async function generateFirstRoundSwiss(tournament){
  // console.log("generateFirstRoundSwiss");
  let pairings = [];
  let outs = [];
  let players = [];

  let retorno_players = await PlayersController.listFromTournament(null, tournament.uuid, tournament.ordering_sequence);
  if(retorno_players.ok === 1){

    for (let player of retorno_players.players) {
      console.log(player.name);
      await new Promise((res, rej) => {
        console.log(player.rounds_out);
        if (player.rounds_out[1]) {
          if (!player.rounds_out[1].status) {
            console.log(player.rounds_out[1]);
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

    console.log("players: ")
    console.log(players)
    console.log("outs: ")
    console.log(outs)



    // console.log("retorno_players");
    let total_players = players.length;

    let list_one_count = 0;
    let list_two_count = 0;
    if(total_players % 2 === 0){
      list_one_count = total_players/2;
      list_two_count = total_players/2;
    }else{
      list_two_count = (total_players+1)/2;
      list_one_count = total_players - list_two_count;
    }

    let list_one = [];
    let list_two = [];

    let i = 1;
    let j = 1;
    for(let player of players){
      if(i <= list_one_count){
        list_one[j++] = player;
        if(i === list_one_count){
          j = 1;
        }
        i++;
      }else{
        list_two[j++] = player;
        i++;
      }
    }

    let l = 0;
    for(let k = 1; k <= list_one_count; k++){
      let pairing = [];
      if(k % 2 === 1){
        pairing[0] = list_one[k];
        pairing[1] = list_two[k];
      }else{
        pairing[0] = list_two[k];
        pairing[1] = list_one[k];
      }
      pairings[l++] = pairing;
    }

    if(list_one_count < list_two_count){
      pairings[l++] = [list_two[list_one_count + 1],null];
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

    player_to_send.score = pairings.points * 2;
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
    console.log(error);
    return { ok: 0, error: 1, message: "Não foi possível carregar a biblioteca de emparceiramento suíço." };
  }

  // 1ª tentativa: só permite enfrentar grupos de pontuação adjacentes.
  // 2ª tentativa: sem essa restrição (apenas evita revanches). A restrição
  // podia deixar um jogador sem nenhum adversário possível e a biblioteca
  // lançava exceção, travando a tela.
  let swiss_return = null;
  for (let restrict_score_groups of [true, false]) {
    let input = buildSwissInput(players_to_send, scores, restrict_score_groups);
    try {
      let result = runSwiss(Swiss, input, round_number);
      if (isValidSwissResult(result, input)) {
        swiss_return = result;
        break;
      }
      console.log("Swiss: resultado inválido (restrict_score_groups=".concat(String(restrict_score_groups)).concat(")"));
      console.log(result);
    } catch (error) {
      console.log("Swiss: erro (restrict_score_groups=".concat(String(restrict_score_groups)).concat(")"));
      console.log(error);
    }
  }

  if (!swiss_return) {
    return {
      ok: 0,
      error: 1,
      message: "Não foi possível gerar um emparceiramento válido para a rodada ".concat(String(round_number))
        .concat(": não há adversários disponíveis que ainda não tenham se enfrentado. Verifique se o número de rodadas é compatível com a quantidade de jogadores.")
    };
  }

  let player_by_id = {};
  for (let player_to_send of players_to_send) {
    player_by_id[player_to_send.id] = player_to_send;
  }

  let group_pairings = [];
  let bye_pairings = [];
  for (let pairing_generated of swiss_return) {
    let player_a = player_by_id[pairing_generated.player1];
    let player_b = (pairing_generated.player2 !== null && pairing_generated.player2 !== undefined) ? player_by_id[pairing_generated.player2] : null;

    if (!player_b) {
      bye_pairings.push([player_a.player, null]);
      continue;
    }

    let points = player_a.score + player_b.score;
    if (!group_pairings[points]) {
      group_pairings[points] = [];
    }
    group_pairings[points].push([player_a.player, player_b.player]);
  }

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

// Chama a biblioteca tratando antes o jogador que não tem nenhum adversário
// possível (todos já enfrentados ou bloqueados pela regra de cores). A
// biblioteca deixa esse jogador fora do vetor do blossom e, quando o
// embaralhamento interno o coloca no último índice, lança exceção (falhava ao
// acaso, ~1 em 3 vezes, ex.: 3 jogadores na 3ª rodada). Ele só pode ficar de
// bye, então o bye é atribuído aqui e o restante vai para a biblioteca.
function runSwiss(Swiss, input, round_number) {
  let isolated = input.filter((player) => !input.some((other) => other.id !== player.id && canMeet(player, other)));
  if (isolated.length === 0) {
    return Swiss(input, round_number, false, true);
  }
  if (isolated.length > 1 || input.length % 2 === 0) {
    return null; // mais de um jogador sem adversário: não há emparceiramento válido
  }
  let rest = input.filter((player) => player.id !== isolated[0].id);
  let result = (rest.length > 0) ? Swiss(rest, round_number, false, true) : [];
  return [...result, { round: round_number, match: result.length + 1, player1: isolated[0].id, player2: null }];
}

// Mesmas restrições "duras" da biblioteca: revanche (avoid) e três cores
// iguais seguidas (dois jogadores com "ww" ou dois com "bb" nas últimas rodadas).
function canMeet(player, other) {
  if (player.avoid.includes(other.id) || other.avoid.includes(player.id)) {
    return false;
  }
  let last_player = player.colors.slice(-2).join('');
  let last_other = other.colors.slice(-2).join('');
  return !((last_player === 'ww' && last_other === 'ww') || (last_player === 'bb' && last_other === 'bb'));
}

function buildSwissInput(players_to_send, scores, restrict_score_groups) {
  return players_to_send.map((player) => {
    let avoid = [...player.avoid];

    if (restrict_score_groups) {
      let index = scores.indexOf(player.score);
      let able_scores = [
        scores[Math.max(index - 1, 0)],
        scores[index],
        scores[Math.min(index + 1, scores.length - 1)],
      ];
      for (let other of players_to_send) {
        if (other.id !== player.id && !able_scores.includes(other.score) && !avoid.includes(other.id)) {
          avoid.push(other.id);
        }
      }
    }

    // Cópia: a biblioteca altera os objetos recebidos.
    return {
      id: player.id,
      score: player.score,
      pairedUpDown: player.pairedUpDown,
      receivedBye: player.receivedBye,
      avoid: avoid,
      colors: [...player.colors]
    };
  });
}

// Confere o resultado da biblioteca: cada jogador uma única vez, quantidade
// certa de byes e nenhum confronto que a lista "avoid" proíbe (revanches ou,
// na 1ª tentativa, grupos de pontuação não adjacentes).
function isValidSwissResult(result, players_input) {
  if (!Array.isArray(result) || result.length === 0) {
    return false;
  }
  let players_count = players_input.length;
  let avoid_by_id = {};
  for (let player of players_input) {
    avoid_by_id[player.id] = player.avoid || [];
  }

  let seen = new Set();
  let byes = 0;
  for (let match of result) {
    if (match.player1 === null || match.player1 === undefined || seen.has(match.player1) || !avoid_by_id[match.player1]) {
      return false;
    }
    seen.add(match.player1);

    if (match.player2 === null || match.player2 === undefined) {
      byes++;
      continue;
    }
    if (match.player2 === match.player1 || seen.has(match.player2) || !avoid_by_id[match.player2]) {
      return false;
    }
    if (avoid_by_id[match.player1].includes(match.player2) || avoid_by_id[match.player2].includes(match.player1)) {
      return false;
    }
    seen.add(match.player2);
  }
  return seen.size === players_count && byes === players_count % 2;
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
    console.log(error);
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
      // Jogador ausente na rodada: recebe os pontos configurados em rounds_out.
      let round_config = (pairing[0].rounds_out) ? pairing[0].rounds_out[number] : null;
      return {
        number: table_number,
        player_a_uuid: pairing[0].uuid,
        player_b_uuid: null,
        have_result: true,
        player_a_result: (round_config && round_config.points) ? round_config.points : 0,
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
  // console.log("generateSchuringTournament");
  let players_request = await PlayersController.listFromTournament(null, tournament.uuid, ["START_NUMBER", "ALPHABETICAL"]);
  if(!players_request || players_request.ok !== 1){
    return { ok: 0, error: 1, message: "Não foi possível carregar os jogadores do torneio." };
  }

  let players = [...players_request.players];
  let robinjs_rounds = bergerRounds(players);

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
      // console.log(last_round)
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
    console.log("updateStandings: ".concat(round_uuid))
    let round_request = await get(null,round_uuid);
    if(round_request.ok === 1){
      let round = round_request.round;
      let tournament = round.tournament;

      // console.log(round);

      let remove_by_round_request = await StandingsController.removeByRound(null,round.uuid);
      if(remove_by_round_request.ok === 1){

        let all_players_request = await PlayersController.listByTournament(null,tournament.uuid);
        if(all_players_request.ok === 1){
          for(let player of all_players_request.players){
            // console.log("Part1")
            await generateStandingPoints(null,tournament,round,player);
          }
          // console.log("Part2")
          await generateStandingTiebreaks(null, tournament, round);
          // console.log("Part3")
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
                // console.log("Next round: ".concat(next_round_request.round.uuid));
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
              // console.log("Next round: ".concat(next_round_request.round.uuid));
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
    // console.log("generateStandingPoints");
    // console.log(player);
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

    // console.log(round);

    let pairings_return = await PairingsController.listPlayerPairings(null, tournament.uuid, player.uuid, round.number);
    // console.log("Player pairings");
    // console.log(pairings_return);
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
  // console.log("generateStandingTiebreaks");
  // console.log("tournament: ".concat(tournament.uuid));
  // console.log("round: ".concat(round.uuid));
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
  // console.log("orderPlayersTournament");
  // console.log("tournament: ".concat(tournament.uuid));
  // console.log("round: ".concat(round.uuid));
  let standings_request = await StandingsController.listFromRound(null,tournament.uuid,round.uuid);
  if(standings_request.ok === 1){
    let standings = standings_request.standings;
    // console.log(standings);
    // console.log("sorting");
    standings.sort(sortFunction);
    // console.log(standings);
    let place = 1;
    for(let standing of standings){
      standing.place = place++;
      // console.log("Place: ".concat(String(place-1)));
      // console.log(standing);
      await StandingsController.update(null,standing);
    }
  }

}
async function orderPlayersCategories(e, tournament, round) {
  // console.log("orderPlayersCategories");
  // console.log("tournament: ".concat(tournament.uuid));
  // console.log("round: ".concat(round.uuid));
  for (let category of tournament.categories){
    let standings_request = await StandingsController.listFromCategory(null, tournament.uuid, category.uuid, round.uuid);
    if (standings_request.ok === 1) {
      let standings = standings_request.standings;
      // console.log(standings);
      // console.log("standings_request");
      standings.sort(sortFunction);
      // console.log(standings);
      let place = 1;
      for (let standing of standings) {
        // console.log("category_standing");
        standing.category_place = place++;
        // console.log("Place: ".concat(String(place-1)));
        // console.log(standing);
        await StandingsController.update(null, standing);
      }
    }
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
