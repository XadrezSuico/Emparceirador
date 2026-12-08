const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const tb = require('../helpers/unplayed-rounds.helper');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

// Atalhos para montar emparceiramentos como o banco devolve.
const game = (round_number, a, b, ra, rb) => ({
  round_number, player_a_uuid: a, player_b_uuid: b, player_a_result: ra, player_b_result: rb,
  player_a_wo: false, player_b_wo: false, have_result: true, is_bye: false,
});
// Vitória de `winner` por W.O. (o outro não compareceu).
const forfeit = (round_number, winner, loser) => ({
  round_number, player_a_uuid: winner, player_b_uuid: loser, player_a_result: 1, player_b_result: 0,
  player_a_wo: false, player_b_wo: true, have_result: true, is_bye: false,
});
const bye = (round_number, a, points, bye_type) => ({
  round_number, player_a_uuid: a, player_b_uuid: null, player_a_result: points, player_b_result: 0,
  player_a_wo: false, player_b_wo: false, have_result: true, is_bye: true, bye_type,
});

test('Buchholz e Sonneborn-Berger sem rodadas não jogadas', () => {
  const ctx = tb.createContext([
    game(1, 'A', 'B', 1, 0), game(1, 'C', 'D', 0.5, 0.5),
    game(2, 'A', 'C', 1, 0), game(2, 'B', 'D', 0, 1),
  ], ['A', 'B', 'C', 'D'], 2);
  assert.deepEqual(['A', 'B', 'C', 'D'].map(ctx.score), [2, 0, 0.5, 1.5]);
  assert.deepEqual(['A', 'B', 'C', 'D'].map((p) => tb.buchholz(ctx, p)), [0.5, 3.5, 3.5, 0.5]);
  assert.equal(tb.sonnebornBerger(ctx, 'A'), 0.5);
  assert.equal(tb.sonnebornBerger(ctx, 'D'), 0.25);
});

test('bye do emparceiramento: adversário fictício limitado a empate x rodadas (C.07 16.4)', () => {
  const ctx = tb.createContext([game(1, 'A', 'B', 1, 0), bye(1, 'C', 1, 'PAB')], ['A', 'B', 'C'], 1);
  // Pontuação própria 1, limite 0,5 x 1 rodada = 0,5.
  assert.equal(tb.buchholz(ctx, 'C'), 0.5);
  assert.equal(tb.sonnebornBerger(ctx, 'C'), 0.5);
  assert.equal(tb.buchholz(ctx, 'A'), 0);
});

test('W.O.: limitado à pontuação ajustada do adversário escalado; corte 1 elimina primeiro a VUR (C.07 16.4 e 16.5)', () => {
  const ctx = tb.createContext([
    forfeit(1, 'A', 'B'), game(1, 'C', 'D', 1, 0),
    game(2, 'B', 'D', 1, 0), game(2, 'A', 'C', 0.5, 0.5),
  ], ['A', 'B', 'C', 'D'], 2);
  assert.deepEqual(['A', 'B', 'C', 'D'].map(ctx.score), [1.5, 1, 1.5, 0]);

  // A: vitória por W.O. contra B -> min(1,5; 1) = 1; partida contra C -> 1,5.
  assert.equal(tb.buchholz(ctx, 'A'), 2.5);
  assert.equal(tb.buchholz(ctx, 'A', 1), 1.5);
  // B: derrota por W.O. (VUR) -> min(1; 1,5) = 1; partida contra D -> 0.
  assert.equal(tb.buchholz(ctx, 'B'), 1);
  // O corte do pior resultado elimina a VUR (valor 1), não o 0 da partida jogada.
  assert.equal(tb.buchholz(ctx, 'B', 1), 0);
  // Corte do melhor resultado continua o normal.
  assert.equal(tb.buchholz(ctx, 'B', 0, 1), 0);
});

test('ausência na última rodada conta como empate para os adversários (C.07 16.2.5 e 16.3)', () => {
  const ctx = tb.createContext([
    game(1, 'A', 'B', 1, 0), game(1, 'C', 'D', 1, 0),
    game(2, 'A', 'C', 1, 0), bye(2, 'B', 0, 'ABSENT'), bye(2, 'D', 0, 'ABSENT'),
  ], ['A', 'B', 'C', 'D'], 2);
  assert.equal(ctx.score('B'), 0);
  assert.equal(ctx.adjustedScore('B'), 0.5);
  // A enfrentou B (ajustado 0,5) e C (1).
  assert.equal(tb.buchholz(ctx, 'A'), 1.5);
  // B: partida contra A (2) + bye pedido limitado à própria pontuação (0).
  assert.equal(tb.buchholz(ctx, 'B'), 2);
});

test('ausência seguida de rodada jogada conta os pontos reais (C.07 16.2.3)', () => {
  const ctx = tb.createContext([
    bye(1, 'A', 0, 'ABSENT'), game(1, 'B', 'C', 1, 0),
    game(2, 'A', 'B', 0, 1), bye(2, 'C', 1, 'PAB'),
  ], ['A', 'B', 'C'], 2);
  assert.equal(ctx.adjustedScore('A'), 0);
  assert.equal(tb.buchholz(ctx, 'B'), 1 + 0);
});

test('Schüring: W.O. é partida normal e a folga não entra (C.07 15.2)', () => {
  const ctx = tb.createContext([
    forfeit(1, 'A', 'B'), bye(1, 'C', 0),
    game(2, 'A', 'C', 0.5, 0.5), bye(2, 'B', 0),
  ], ['A', 'B', 'C'], 2, { swiss: false });
  assert.equal(tb.buchholz(ctx, 'A'), 0 + 0.5);
  assert.equal(tb.buchholz(ctx, 'B'), 1.5);
});

test('confronto direto e Arranz ignoram W.O.', () => {
  const ctx = tb.createContext([
    forfeit(1, 'A', 'B'), game(1, 'C', 'D', 0.5, 0.5),
    game(2, 'C', 'A', 0.5, 0.5), game(2, 'D', 'B', 0, 1),
  ], ['A', 'B', 'C', 'D'], 2);
  // A e B só "jogaram" por W.O.: o confronto direto não se aplica.
  assert.equal(tb.directEncounter(ctx, 'A', ['B']), 0);
  assert.equal(tb.directEncounter(ctx, 'C', ['A']), 0.5);
  // A: W.O. ignorado + empate de Negras (0,6). C: empate de Brancas (0,4) x 2.
  assert.equal(tb.round(tb.arranz(ctx, 'A')), 0.6);
  assert.equal(tb.round(tb.arranz(ctx, 'C')), 0.8);
  assert.equal(tb.round(tb.arranz(ctx, 'B')), 1);
});

test('dados antigos sem bye_type: bye de 1 ponto é PAB, de 0 é ausência', () => {
  assert.equal(tb.classify(bye(1, 'A', 1), 'a').type, tb.TYPE.PAB);
  assert.equal(tb.classify(bye(1, 'A', 0), 'a').type, tb.TYPE.REQUESTED_BYE);
  assert.equal(tb.classify(bye(1, 'A', 0.5, 'PAB'), 'a').type, tb.TYPE.PAB);
});

// --- Integração com o banco ---

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

async function drawAll(round_uuid) {
  const list = await c.pairings.listFromRound(null, round_uuid);
  for (const p of list.pairings) {
    if (p.is_bye) continue;
    await c.pairings.update(null, { ...p, player_a_result: 0.5, player_b_result: 0.5, player_a_wo: false, player_b_wo: false, have_result: true }, true);
  }
  return list.pairings;
}

// A biblioteca embaralha os jogadores com Math.random. Na 3ª rodada com 3
// jogadores, o único sem adversário possível a fazia falhar quando caía no
// último índice (~1 em 3). Fixando Math.random, o embaralhamento fica
// determinístico: 0,999 mantém a ordem, 0,5 e 0 põem o 2º e o 1º no fim.
async function generateRoundWithRandom(tournament_uuid, random_value) {
  const original = Math.random;
  Math.random = () => random_value;
  try {
    return await c.rounds.generateRound(null, tournament_uuid);
  } finally {
    Math.random = original;
  }
}

for (const random_value of [0.999, 0.5, 0]) {
  test(`pontos do bye configuráveis; quem recebeu o bye não recebe outro, mesmo valendo ½ (C.04.1 art. 4) [random=${random_value}]`, async () => {
    const T = await createTournament(c, event.uuid, { rounds_number: 3, bye_points: 0.5, tiebreaks: ['XZT_002', 'XZT_004', 'XZT_006'] });
    assert.equal((await c.tournaments.get(null, T)).tournament.bye_points, 0.5);
    const category_uuid = await defaultCategory(c, T);
    for (const name of ['Ana', 'Bia', 'Caio']) await c.players.create(null, T, { name, category_uuid });

    const bye_receivers = new Set();
    let first_round_uuid = null;
    for (let round = 1; round <= 3; round++) {
      const g = await generateRoundWithRandom(T, random_value);
      assert.equal(g.ok, 1, `rodada ${round}: ${g.message}`);
      first_round_uuid = first_round_uuid || g.data.uuid;
      const pairings = await drawAll(g.data.uuid);
      const byes = pairings.filter((p) => p.is_bye);
      assert.equal(byes.length, 1);
      assert.equal(byes[0].bye_type, 'PAB');
      assert.equal(byes[0].player_a_result, 0.5);
      assert.ok(!bye_receivers.has(byes[0].player_a_uuid), `bye repetido na rodada ${round}`);
      bye_receivers.add(byes[0].player_a_uuid);
    }
    // Como a tela faz depois de lançar resultados.
    assert.equal((await c.rounds.updateStandings(null, first_round_uuid)).ok, 1);

    // Todos: 2 empates + bye de ½ = 1,5. Buchholz de cada um: dois adversários
    // de 1,5 + bye limitado a min(1,5; 0,5 x 3) = 1,5 -> 4,5; com corte, 3.
    // Sonneborn-Berger: 1,5 x ½ em cada uma das 3 rodadas = 2,25.
    const last = await c.rounds.getLastRound(null, T);
    const st = await c.standings.listFromRound(null, T, last.round.uuid);
    for (const s of st.standings) {
      assert.equal(s.points, 1.5);
      assert.deepEqual(s.tiebreaks.map((t) => t.value_order), [4.5, 3, 2.25]);
    }
  });
}

test('ausente na rodada é gravado como ABSENT e não conta como bye recebido', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 2 });
  const category_uuid = await defaultCategory(c, T);
  for (const name of ['P1', 'P2', 'P3', 'P4']) await c.players.create(null, T, { name, category_uuid });
  const players = (await c.players.listFromTournament(null, T)).players;
  const absent = players[0];
  const rounds_out = { 1: { status: false, points: 0 }, 2: { status: true, points: 0 } };
  assert.equal((await c.players.update(null, { ...absent, category_uuid, rounds_out })).ok, 1);

  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  const pairings = await drawAll(g.data.uuid);
  const without_opponent = pairings.filter((p) => !p.player_b_uuid);
  // 3 presentes: 1 bye do emparceiramento + 1 ausente.
  assert.deepEqual(without_opponent.map((p) => p.bye_type).sort(), ['ABSENT', 'PAB']);
  const absent_pairing = without_opponent.find((p) => p.bye_type === 'ABSENT');
  assert.equal(absent_pairing.player_a_uuid, absent.uuid);
  assert.equal(absent_pairing.player_a_result, 0);
});

test('critérios de contagem da FIDE: vitórias, partidas vencidas, Negras e progressiva', () => {
  // A: R1 vence B de Brancas; R2 vence C por W.O.; R3 bye de 1 ponto.
  // B: R1 perde de Negras; R2 vence D de Negras; R3 empata com C de Negras.
  const ctx = tb.createContext([
    game(1, 'A', 'B', 1, 0), game(1, 'C', 'D', 0, 1),
    forfeit(2, 'A', 'C'), game(2, 'D', 'B', 0, 1),
    bye(3, 'A', 1, 'PAB'), game(3, 'C', 'B', 0.5, 0.5),
  ], ['A', 'B', 'C', 'D'], 3);

  assert.equal(tb.wins(ctx, 'A'), 3, 'W.O. e bye de 1 ponto contam como vitória');
  assert.equal(tb.gamesWon(ctx, 'A'), 1, 'só a partida no tabuleiro');
  assert.equal(tb.blackGames(ctx, 'B'), 3);
  assert.equal(tb.blackWins(ctx, 'B'), 1);
  assert.equal(tb.blackGames(ctx, 'C'), 0, 'W.O. não conta como partida de Negras');
  // A: 1, 2, 3 -> 6. B: 0, 1, 1,5 -> 2,5.
  assert.equal(tb.progressive(ctx, 'A'), 6);
  assert.equal(tb.progressive(ctx, 'B'), 2.5);
});

test('média de rating dos adversários: só partidas jogadas e adversários com rating', () => {
  const ctx = tb.createContext([
    game(1, 'A', 'B', 1, 0), forfeit(2, 'A', 'C'), game(3, 'D', 'A', 0.5, 0.5), game(4, 'A', 'E', 0, 1),
  ], ['A', 'B', 'C', 'D', 'E'], 4);
  const ratings = new Map([['B', 1800], ['C', 2400], ['D', 1901], ['E', 0]]);
  // B (1800) e D (1901); C só por W.O.; E sem rating. (1800 + 1901) / 2 = 1850,5 -> 1851.
  assert.equal(tb.averageRatingOfOpponents(ctx, 'A', ratings), 1851);
  assert.equal(tb.averageRatingOfOpponents(ctx, 'C', ratings), 0, 'sem partidas jogadas');
});

test('média de rating dos adversários usa os ratings cadastrados (FIDE, senão Nacional)', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 1, tiebreaks: ['XZT_013', 'XZT_008'] });
  const category_uuid = await defaultCategory(c, T);
  await c.players.create(null, T, { name: 'Com FIDE', category_uuid, fide_rating: 2000, nat_rating: 1500 });
  await c.players.create(null, T, { name: 'Só Nacional', category_uuid, nat_rating: 1700 });

  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  await drawAll(g.data.uuid);
  assert.equal((await c.rounds.updateStandings(null, g.data.uuid)).ok, 1);

  const st = (await c.standings.listFromRound(null, T, g.data.uuid)).standings;
  const by_name = Object.fromEntries(st.map((s) => [s.player.name, s.tiebreaks[0].value_order]));
  assert.equal(by_name['Com FIDE'], 1700, 'adversário só tem rating Nacional');
  assert.equal(by_name['Só Nacional'], 2000, 'adversário tem FIDE, que tem prioridade');
  assert.ok(st.every((s) => s.tiebreaks[1].value_order === 0), 'empate não é vitória');
});
