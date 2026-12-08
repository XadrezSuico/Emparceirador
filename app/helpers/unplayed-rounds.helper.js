// Rodadas não jogadas nos desempates — FIDE Tie-Break Regulations (C.07),
// versão aprovada em 02/02/2026 e aplicada desde 01/03/2026, artigos 15 e 16.
//
// Funções puras (sem banco), usadas por tiebreak.controller.js.
//
// Categorias de rodada (art. 16.2):
//   16.2.1 bye do emparceiramento ou bye de ponto inteiro       -> PAB
//   16.2.2 vitória por W.O.                                     -> FORFEIT_WIN
//   16.2.3 bye pedido/ausência seguido de rodada não-VUR         -> REQUESTED_BYE (followed = true)
//   16.2.4 derrota por W.O.                                     -> FORFEIT_LOSS
//   16.2.5 bye pedido/ausência seguido só de VURs, ou na última -> REQUESTED_BYE (followed = false)
// VUR ("voluntary unplayed round", art. 16.1.2): bye pedido ou derrota por W.O.

const WIN_POINTS = 1;
const DRAW_POINTS = 0.5;

const TYPE = {
  PLAYED: 'PLAYED',
  PAB: 'PAB',
  FORFEIT_WIN: 'FORFEIT_WIN',
  FORFEIT_LOSS: 'FORFEIT_LOSS',
  REQUESTED_BYE: 'REQUESTED_BYE',
};

function isVur(type) {
  return type === TYPE.REQUESTED_BYE || type === TYPE.FORFEIT_LOSS;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// Classifica a rodada de um jogador a partir do emparceiramento.
// pairing: { player_a_uuid, player_b_uuid, player_a_result, player_b_result,
//            player_a_wo, player_b_wo, have_result, is_bye, bye_type }
function classify(pairing, place) {
  const own_wo = (place === 'a') ? pairing.player_a_wo : pairing.player_b_wo;
  const opp_wo = (place === 'a') ? pairing.player_b_wo : pairing.player_a_wo;
  const raw_points = (place === 'a') ? pairing.player_a_result : pairing.player_b_result;
  // Mesma regra da pontuação da classificação: sem resultado ou ausente por W.O. = 0.
  const points = (pairing.have_result && !own_wo) ? num(raw_points) : 0;

  if (pairing.is_bye || !pairing.player_b_uuid) {
    let type;
    if (pairing.bye_type === 'PAB') {
      type = TYPE.PAB;
    } else if (pairing.bye_type === 'ABSENT') {
      // Ausência com ponto inteiro também é "full-point bye" (16.2.1).
      type = (points >= WIN_POINTS) ? TYPE.PAB : TYPE.REQUESTED_BYE;
    } else {
      // Dados antigos (sem bye_type): o bye do emparceiramento sempre valeu 1 ponto.
      type = (points >= WIN_POINTS) ? TYPE.PAB : TYPE.REQUESTED_BYE;
    }
    return { type, points, opponent_uuid: null };
  }

  const opponent_uuid = (place === 'a') ? pairing.player_b_uuid : pairing.player_a_uuid;
  if (own_wo) return { type: TYPE.FORFEIT_LOSS, points, opponent_uuid };
  if (opp_wo) return { type: TYPE.FORFEIT_WIN, points, opponent_uuid };
  return { type: TYPE.PLAYED, points, opponent_uuid, color: (place === 'a') ? 'w' : 'b' };
}

// Monta o histórico de cada jogador até a rodada `round_count`.
// pairings: lista com o campo extra `round_number`.
// player_uuids: todos os jogadores do torneio (quem não tem emparceiramento numa
// rodada — ex.: inscrito depois — conta como bye pedido de 0 ponto).
function buildHistory(pairings, player_uuids, round_count) {
  const history = new Map();
  for (const uuid of player_uuids) history.set(uuid, []);

  for (const pairing of pairings) {
    if (pairing.round_number > round_count) continue;
    for (const place of ['a', 'b']) {
      const uuid = (place === 'a') ? pairing.player_a_uuid : pairing.player_b_uuid;
      if (!uuid) continue;
      if (!history.has(uuid)) history.set(uuid, []);
      history.get(uuid)[pairing.round_number] = { round: pairing.round_number, ...classify(pairing, place) };
    }
  }

  for (const [, rounds] of history) {
    for (let r = 1; r <= round_count; r++) {
      if (!rounds[r]) rounds[r] = { round: r, type: TYPE.REQUESTED_BYE, points: 0, opponent_uuid: null };
    }
    // 16.2.3 x 16.2.5: o bye pedido é seguido de alguma rodada não-VUR?
    for (let r = 1; r <= round_count; r++) {
      if (rounds[r].type !== TYPE.REQUESTED_BYE) continue;
      let followed = false;
      for (let next = r + 1; next <= round_count && !followed; next++) {
        if (!isVur(rounds[next].type)) followed = true;
      }
      rounds[r].followed_by_non_vur = followed;
    }
  }
  return history;
}

// Contexto de cálculo de uma rodada: pontuação, pontuação ajustada e as
// contribuições de cada rodada para Buchholz / Sonneborn-Berger.
function createContext(pairings, player_uuids, round_count, { swiss = true } = {}) {
  const history = buildHistory(pairings, player_uuids, round_count);
  const rounds = (uuid) => (history.get(uuid) || []).slice(1, round_count + 1);

  const score_cache = new Map();
  function score(uuid) {
    if (!score_cache.has(uuid)) score_cache.set(uuid, rounds(uuid).reduce((sum, r) => sum + r.points, 0));
    return score_cache.get(uuid);
  }

  // Art. 16.3: pontuação do jogador vista pelos adversários. Byes pedidos sem
  // rodada não-VUR depois (16.2.5) valem como empate; o resto, os pontos obtidos.
  const adjusted_cache = new Map();
  function adjustedScore(uuid) {
    if (!adjusted_cache.has(uuid)) {
      adjusted_cache.set(uuid, rounds(uuid).reduce((sum, r) => {
        const is_16_2_5 = r.type === TYPE.REQUESTED_BYE && !r.followed_by_non_vur;
        return sum + (is_16_2_5 ? DRAW_POINTS : r.points);
      }, 0));
    }
    return adjusted_cache.get(uuid);
  }

  // Valor de "pontuação do adversário" de cada rodada do jogador.
  // Suíço (art. 16.4): rodada não jogada = partida contra um adversário fictício
  // com a pontuação do próprio jogador, limitada à pontuação ajustada do
  // adversário escalado (W.O.) ou a empate x número de rodadas (byes).
  // Sistemas com emparceiramento pré-determinado (Schüring, art. 15.2): W.O.
  // conta como partida normal e a rodada de folga não contribui.
  function contributions(uuid) {
    const own_score = score(uuid);
    const result = [];
    for (const r of rounds(uuid)) {
      let value;
      if (r.type === TYPE.PLAYED) {
        value = swiss ? adjustedScore(r.opponent_uuid) : score(r.opponent_uuid);
      } else if (!swiss) {
        if (r.opponent_uuid) value = score(r.opponent_uuid); // W.O. = partida normal
        else continue; // folga do round-robin
      } else if (r.type === TYPE.FORFEIT_WIN || r.type === TYPE.FORFEIT_LOSS) {
        value = Math.min(own_score, adjustedScore(r.opponent_uuid));
      } else {
        value = Math.min(own_score, DRAW_POINTS * round_count);
      }
      result.push({ round: r.round, type: r.type, value, points: r.points, vur: swiss && isVur(r.type) });
    }
    return result;
  }

  return { history, rounds, score, adjustedScore, contributions };
}

// Cortes (art. 14 e 16.5): no corte do menor valor, se o jogador tem VURs, corta
// primeiro a menor contribuição vinda de uma VUR (16.5.1); repete a regra a cada
// corte adicional (16.5.2). O corte do maior valor é o normal.
function applyCuts(items, cut_lowest = 0, cut_highest = 0, key = 'value') {
  const left = [...items];
  const removeMin = (list) => {
    let best = null;
    for (const item of list) if (best === null || item[key] < best[key]) best = item;
    left.splice(left.indexOf(best), 1);
  };
  for (let i = 0; i < cut_lowest && left.length > 0; i++) {
    const vurs = left.filter((item) => item.vur);
    removeMin(vurs.length > 0 ? vurs : left);
  }
  for (let i = 0; i < cut_highest && left.length > 0; i++) {
    let best = null;
    for (const item of left) if (best === null || item[key] > best[key]) best = item;
    left.splice(left.indexOf(best), 1);
  }
  return left;
}

function buchholz(context, uuid, cut_lowest = 0, cut_highest = 0) {
  return applyCuts(context.contributions(uuid), cut_lowest, cut_highest)
    .reduce((sum, item) => sum + item.value, 0);
}

// Art. 9.1: soma, por rodada, da pontuação do adversário x pontos obtidos contra ele.
function sonnebornBerger(context, uuid) {
  return context.contributions(uuid).reduce((sum, item) => sum + item.value * item.points, 0);
}

// Confronto direto (art. 6.1.1): no suíço, partidas por W.O. não contam.
// Mantém a regra do sistema: se algum empatado não jogou contra o jogador, 0.
function directEncounter(context, uuid, tied_uuids) {
  if (tied_uuids.length === 0) return 0;
  let points = 0;
  for (const other of tied_uuids) {
    const games = context.rounds(uuid).filter((r) => r.type === TYPE.PLAYED && r.opponent_uuid === other);
    if (games.length === 0) return 0;
    for (const game of games) points += game.points;
  }
  return points;
}

// Sistema Arranz: empate de Brancas vale 0,4 e de Negras 0,6. W.O. é ignorado
// (decisão do projeto); byes continuam contando os pontos recebidos.
function arranz(context, uuid) {
  let points = 0;
  for (const r of context.rounds(uuid)) {
    if (r.type === TYPE.FORFEIT_WIN || r.type === TYPE.FORFEIT_LOSS) continue;
    if (r.type === TYPE.PLAYED && r.points === DRAW_POINTS) {
      points += (r.color === 'w') ? 0.4 : 0.6;
    } else {
      points += r.points;
    }
  }
  return points;
}

// --- Critérios de contagem (FIDE C.07, seção "Number of ...") ---

// Vitórias: rodadas em que obteve os pontos de uma vitória, jogando ou não
// (vitória por W.O. e bye de ponto inteiro contam).
function wins(context, uuid) {
  return context.rounds(uuid).filter((r) => r.points >= WIN_POINTS).length;
}

// Partidas vencidas no tabuleiro (sem W.O. nem bye).
function gamesWon(context, uuid) {
  return context.rounds(uuid).filter((r) => r.type === TYPE.PLAYED && r.points >= WIN_POINTS).length;
}

// Partidas jogadas de Negras no tabuleiro.
function blackGames(context, uuid) {
  return context.rounds(uuid).filter((r) => r.type === TYPE.PLAYED && r.color === 'b').length;
}

// Partidas vencidas de Negras no tabuleiro.
function blackWins(context, uuid) {
  return context.rounds(uuid).filter((r) => r.type === TYPE.PLAYED && r.color === 'b' && r.points >= WIN_POINTS).length;
}

// Pontuação progressiva: soma das pontuações acumuladas ao fim de cada rodada.
function progressive(context, uuid) {
  let accumulated = 0;
  let sum = 0;
  for (const r of context.rounds(uuid)) {
    accumulated += r.points;
    sum += accumulated;
  }
  return sum;
}

// Média de rating dos adversários (ARO): só partidas jogadas no tabuleiro e
// adversários com rating; arredondada para o inteiro mais próximo.
// ratings: Map uuid -> rating (ou ausente/0 para sem rating).
function averageRatingOfOpponents(context, uuid, ratings) {
  const values = context.rounds(uuid)
    .filter((r) => r.type === TYPE.PLAYED)
    .map((r) => Number(ratings.get(r.opponent_uuid)) || 0)
    .filter((rating) => rating > 0);
  if (values.length === 0) return 0;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

// Evita resíduos de ponto flutuante (ex.: 0.1 + 0.2) nos valores exibidos.
function round(value) {
  return Math.round(value * 1000) / 1000;
}

module.exports = {
  TYPE, WIN_POINTS, DRAW_POINTS,
  classify, buildHistory, createContext, applyCuts,
  buchholz, sonnebornBerger, directEncounter, arranz, round,
  wins, gamesWon, blackGames, blackWins, progressive, averageRatingOfOpponents,
};
