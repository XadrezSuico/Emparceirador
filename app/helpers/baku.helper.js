// Suíço acelerado pelo método Baku (FIDE C.04.7, "FIDE-approved Accelerated
// Systems", em vigor desde 1º/2/2026).
//
// - Antes da 1ª rodada, a lista é dividida em dois grupos: GA, a primeira
//   metade arredondada para cima até um número par (2 × ⌈N/4⌉; ex.: 161
//   jogadores → 82), e GB, os demais.
// - Jogadores inscritos depois entram pela regra geral (aqui, com o próximo
//   número inicial): o último jogador do GA continua o mesmo. Por isso o
//   tamanho do GA é gravado no torneio ao emparceirar a 1ª rodada.
// - Rodadas aceleradas: a primeira metade do torneio (arredondada para cima).
//   Na primeira metade delas (arredondada para cima) os jogadores do GA recebem
//   pontos virtuais iguais aos de uma vitória; nas demais aceleradas, metade.
//   Ex.: 9 rodadas → 5 aceleradas: 1 ponto nas rodadas 1-3 e ½ nas 4-5.
// - Os pontos virtuais só servem para o emparceiramento (pontuação de
//   emparceiramento = pontos + virtuais). A classificação não muda.
// - Só vale com vitória = 2 empates e derrota = 0, que é o caso do programa.

const WIN_POINTS = 1;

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

// O jogador está no GA? ga_size é o nº inicial do último jogador do GA.
function inGroupA(player, ga_size) {
  const start = Number(player && player.start_number);
  return Number.isFinite(start) && start >= 1 && start <= Number(ga_size || 0);
}

// Pontos virtuais de cada rodada 1..up_to_round para os jogadores do GA:
// Map uuid -> [virtuais da rodada 1, da rodada 2, ...]. Vazio se o torneio
// não é acelerado.
function accelerationTable(tournament, players, up_to_round) {
  const table = new Map();
  if (!isBaku(tournament)) return table;
  const ga_size = Number(tournament.acceleration_ga_size) || 0;
  const values = [];
  for (let round = 1; round <= up_to_round; round++) values.push(virtualPoints(round, tournament.rounds_number));
  if (values.every(v => v === 0)) return table;
  for (const player of players) {
    if (inGroupA(player, ga_size)) table.set(player.uuid, values);
  }
  return table;
}

// Texto curto para a tela: em quais rodadas há pontos virtuais.
function describe(rounds_number, players_count) {
  const accelerated = acceleratedRounds(rounds_number);
  const full = Math.ceil(accelerated / 2);
  const parts = [];
  if (full >= 1) parts.push('1 ponto virtual nas rodadas 1'.concat(full > 1 ? '-'.concat(String(full)) : ''));
  if (accelerated > full) {
    parts.push('½ ponto nas rodadas '.concat(String(full + 1)).concat(accelerated > full + 1 ? '-'.concat(String(accelerated)) : ''));
  }
  const ga = (players_count !== undefined) ? ' Grupo de cima (GA): os '.concat(String(groupASize(players_count))).concat(' primeiros.') : '';
  return 'Baku: '.concat(parts.join(' e ') || 'sem rodadas aceleradas').concat('.').concat(ga);
}

module.exports = { isBaku, groupASize, acceleratedRounds, virtualPoints, inGroupA, accelerationTable, describe, WIN_POINTS };
