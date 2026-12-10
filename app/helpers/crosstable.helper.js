// Tabela cruzada do torneio (relatório).
//
// Cada linha tem um número (rank) único, na ordem da tabela: empatados em
// tudo dividem a colocação (place), então a referência ao adversário usa o rank.
//
// Suíço: uma linha por jogador, na ordem da classificação; em cada rodada, o
// rank do adversário, a cor (b = Brancas, p = Pretas/Negras)
// e o resultado (1, ½, 0; W.O.: + / -). Bye do emparceiramento: "bye";
// rodada sem jogar (bye pedido, ausência, retirada): "—"; antes da inscrição: vazio.
//
// Schüring (todos contra todos): grade jogador x jogador pela ordem da
// classificação, com o resultado de cada confronto (mais de um, no turno e
// returno) e "X" na diagonal.
//
// Funções puras: recebem a classificação da rodada (já ordenada) e os
// emparceiramentos até ela (PairingsController.listForTiebreaks).

const HALF = '½';

function resultText(points) {
  const p = Number(points);
  if (p >= 1) return '1';
  if (p >= 0.5) return HALF;
  return '0';
}

function playerRating(player) {
  for (const rating of [player.fide_rating, player.nat_rating, player.xz_rating, player.int_rating]) {
    const value = Number(rating);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

// Rodada de um jogador num emparceiramento: { place: 'a'|'b', pairing }.
function seatOf(pairing, uuid) {
  if (pairing.player_a_uuid === uuid) return 'a';
  if (pairing.player_b_uuid === uuid) return 'b';
  return null;
}

function swissCell(pairing, uuid, rank_of) {
  if (!pairing) return { text: '', kind: 'none' };
  const seat = seatOf(pairing, uuid);
  const own_points = (seat === 'a') ? pairing.player_a_result : pairing.player_b_result;
  if (!pairing.player_b_uuid) {
    if (pairing.bye_type === 'PAB') return { text: 'bye', result: resultText(own_points), kind: 'bye' };
    return { text: '—', result: (Number(own_points) > 0) ? resultText(own_points) : '', kind: 'out' };
  }
  const opponent = (seat === 'a') ? pairing.player_b_uuid : pairing.player_a_uuid;
  const color = (seat === 'a') ? 'b' : 'p';
  const own_wo = (seat === 'a') ? pairing.player_a_wo : pairing.player_b_wo;
  const opp_wo = (seat === 'a') ? pairing.player_b_wo : pairing.player_a_wo;
  let result;
  if (!pairing.have_result) result = '';
  else if (own_wo && opp_wo) result = '-';
  else if (own_wo) result = '-';
  else if (opp_wo) result = '+';
  else result = resultText(own_points);
  return { text: String(rank_of.get(opponent) || '?'), color, result, kind: 'game' };
}

// standings: [{ place, points, tiebreaks: [{ value }], player: {...} }] na ordem da classificação.
// pairings: [{ round_number, player_a_uuid, player_b_uuid, ... }].
function build({ tournament_type, standings, pairings, round_count }) {
  const rank_of = new Map(standings.map((s, i) => [s.player.uuid, i + 1]));
  const by_round = new Map();
  for (const p of pairings) {
    if (p.round_number > round_count) continue;
    if (!by_round.has(p.round_number)) by_round.set(p.round_number, []);
    by_round.get(p.round_number).push(p);
  }
  const rows = standings.map((s, i) => ({
    rank: i + 1,
    place: s.place,
    start_number: s.player.start_number,
    name: s.player.name,
    title: s.player.title || '',
    federation: s.player.federation || '',
    rating: playerRating(s.player),
    points: Number(s.points),
    tiebreaks: (s.tiebreaks || []).map((t) => t.value),
    uuid: s.player.uuid,
  }));

  if (tournament_type === 'SCHURING') {
    // Resultados de cada confronto, na ordem das rodadas.
    const results = new Map();
    for (const round of [...by_round.keys()].sort((a, b) => a - b)) {
      for (const p of by_round.get(round)) {
        if (!p.player_b_uuid) continue;
        for (const uuid of [p.player_a_uuid, p.player_b_uuid]) {
          const opp = (uuid === p.player_a_uuid) ? p.player_b_uuid : p.player_a_uuid;
          const cell = swissCell(p, uuid, rank_of);
          const key = uuid + '|' + opp;
          if (!results.has(key)) results.set(key, []);
          if (cell.result) results.get(key).push(cell.result);
        }
      }
    }
    for (const row of rows) {
      row.cells = rows.map((other) => (other.uuid === row.uuid)
        ? { text: 'X', kind: 'self' }
        : { text: (results.get(row.uuid + '|' + other.uuid) || []).join(' '), kind: 'game' });
    }
    return { type: 'SCHURING', columns: rows.map((r) => r.rank), rows };
  }

  const rounds = [];
  for (let r = 1; r <= round_count; r++) rounds.push(r);
  for (const row of rows) {
    row.cells = rounds.map((r) => {
      const pairing = (by_round.get(r) || []).find((p) => seatOf(p, row.uuid));
      return swissCell(pairing, row.uuid, rank_of);
    });
  }
  return { type: 'SWISS', columns: rounds, rows };
}

module.exports = { build, resultText, playerRating };
