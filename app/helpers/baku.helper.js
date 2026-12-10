// Suíço acelerado pelo método Baku (FIDE C.04.7, "FIDE-approved Accelerated
// Systems", em vigor desde 1º/2/2026).
//
// - Antes da 1ª rodada, a lista é dividida em dois grupos: GA, a primeira
//   metade arredondada para cima até um número par (2 × ⌈N/4⌉; ex.: 161
//   jogadores → 82), e GB, os demais.
// - Jogadores inscritos depois entram pela regra geral (aqui, com o próximo
//   número inicial): o último jogador do GA continua o mesmo. Por isso o
//   tamanho do GA é gravado no torneio ao emparceirar a 1ª rodada, junto com
//   o número de rodadas previsto (se o árbitro mudar o número de rodadas
//   depois, o plano de pontos virtuais não muda).
// - Rodadas aceleradas: a primeira metade do torneio (arredondada para cima).
//   Na primeira metade delas (arredondada para cima) os jogadores do GA recebem
//   pontos virtuais iguais aos de uma vitória; nas demais aceleradas, metade.
//   Ex.: 9 rodadas → 5 aceleradas: 1 ponto nas rodadas 1-3 e ½ nas 4-5.
// - Os pontos virtuais só servem para o emparceiramento (pontuação de
//   emparceiramento = pontos + virtuais). A classificação não muda.
// - Só vale com vitória = 2 empates e derrota = 0, que é o caso do programa.

const { WIN_POINTS } = require('./unplayed-rounds.helper');

function isBaku(tournament) {
  return Boolean(tournament) && tournament.tournament_type === 'SWISS' && tournament.acceleration === 'BAKU';
}

// Tamanho do GA (também o nº inicial do último jogador do GA na 1ª rodada).
function groupASize(players_count) {
  const n = Math.max(0, Math.floor(Number(players_count) || 0));
  return 2 * Math.ceil(n / 4);
}

function acceleratedRounds(rounds_number) {
  return Math.ceil((Number(rounds_number) || 0) / 2);
}

// Pontos virtuais de um jogador do GA na rodada `round`.
function virtualPoints(round, rounds_number) {
  const accelerated = acceleratedRounds(rounds_number);
  if (!(round >= 1 && round <= accelerated)) return 0;
  return (round <= Math.ceil(accelerated / 2)) ? WIN_POINTS : WIN_POINTS / 2;
}

// Número de rodadas que define as rodadas aceleradas: o gravado na 1ª rodada
// (acceleration_rounds) ou, antes dela, o atual.
function scheduleRounds(tournament) {
  return Number(tournament && tournament.acceleration_rounds) || Number(tournament && tournament.rounds_number) || 0;
}

// O jogador está no GA? ga_size é o nº inicial do último jogador do GA.
function inGroupA(player, ga_size) {
  const start = Number(player && player.start_number);
  return Number.isFinite(start) && start >= 1 && start <= Number(ga_size || 0);
}

// Pontos virtuais do jogador na rodada (0 se o torneio não é acelerado ou o
// jogador não está no GA). Único ponto de entrada para os emparceiradores.
// A última rodada nunca é acelerada: se o árbitro reduzir o número de rodadas
// depois da 1ª, o plano gravado poderia alcançá-la, e nela os líderes
// ("topscorers") são definidos pelos pontos reais.
function playerVirtualPoints(tournament, player, round) {
  if (!isBaku(tournament) || !inGroupA(player, tournament.acceleration_ga_size)) return 0;
  const last_round = Number(tournament.rounds_number) || 0;
  if (last_round > 0 && round >= last_round) return 0;
  return virtualPoints(round, scheduleRounds(tournament));
}

// Pontos virtuais de cada rodada 1..up_to_round, para o bbpPairings:
// Map uuid -> [virtuais da rodada 1, da rodada 2, ...], só com os jogadores
// que têm algum ponto virtual (vazio se o torneio não é acelerado).
function accelerationTable(tournament, players, up_to_round) {
  const table = new Map();
  for (const player of players) {
    const values = [];
    for (let round = 1; round <= up_to_round; round++) values.push(playerVirtualPoints(tournament, player, round));
    if (values.some(v => v !== 0)) table.set(player.uuid, values);
  }
  return table;
}

module.exports = { isBaku, groupASize, acceleratedRounds, virtualPoints, scheduleRounds, inGroupA, playerVirtualPoints, accelerationTable };
