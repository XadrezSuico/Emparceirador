const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');
const { buildTrf, parsePairings, roundCell } = require('../helpers/trf.helper');
const { TYPE } = require('../helpers/unplayed-rounds.helper');
const bbp = require('../helpers/bbp-pairings.helper');

const available = bbp.executablePath() !== null;
const skip = available ? false : 'bbpPairings não disponível neste sistema';

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

const ids = new Map([['a', 1], ['b', 2], ['c', 3]]);

test('TRF: códigos de cada tipo de rodada', () => {
  assert.equal(roundCell({ type: TYPE.PLAYED, opponent_uuid: 'b', color: 'w', points: 1 }, ids, 1), '   2 w 1');
  assert.equal(roundCell({ type: TYPE.PLAYED, opponent_uuid: 'c', color: 'b', points: 0.5 }, ids, 1), '   3 b =');
  assert.equal(roundCell({ type: TYPE.PLAYED, opponent_uuid: 'a', color: 'b', points: 0 }, ids, 1), '   1 b 0');
  assert.equal(roundCell({ type: TYPE.PAB, points: 1 }, ids, 1), '0000 - U');
  assert.equal(roundCell({ type: TYPE.PAB, points: 0.5 }, ids, 0.5), '0000 - U');
  // W.O. e ausência não são partidas jogadas: viram "sem adversário" pelo valor.
  assert.equal(roundCell({ type: TYPE.FORFEIT_WIN, opponent_uuid: 'b', points: 1 }, ids, 1), '0000 - F');
  assert.equal(roundCell({ type: TYPE.FORFEIT_WIN, opponent_uuid: 'b', points: 0.5 }, ids, 1), '0000 - H');
  assert.equal(roundCell({ type: TYPE.FORFEIT_LOSS, opponent_uuid: 'a', points: 0 }, ids, 1), '0000 - Z');
  assert.equal(roundCell({ type: TYPE.REQUESTED_BYE, points: 0.5 }, ids, 1), '0000 - H');
});

test('TRF: colunas da linha de jogador e marcação de ausente', () => {
  const history = new Map([
    ['a', [, { type: TYPE.PLAYED, opponent_uuid: 'b', color: 'w', points: 1 }]],
    ['b', [, { type: TYPE.PLAYED, opponent_uuid: 'a', color: 'b', points: 0 }]],
    ['c', [, { type: TYPE.PAB, points: 1 }]],
  ]);
  const trf = buildTrf({
    name: 'Teste', rounds_number: 3, bye_points: 1, next_round: 2,
    players: [{ id: 1, uuid: 'a', name: 'Ana' }, { id: 2, uuid: 'b', name: 'Bruno' }, { id: 3, uuid: 'c', name: 'Caio' }],
    history, absent: new Map([['b', 0.5]]),
  });
  const lines = trf.split('\n');
  assert.deepEqual(lines.slice(0, 4), ['012 Teste', 'XXR 3', 'XXC white1', 'BBU  1.0']);
  const ana = lines[4];
  assert.equal(ana.slice(0, 3), '001');
  assert.equal(ana.slice(4, 8), '   1');
  assert.equal(ana.slice(14, 17), 'Ana');
  assert.equal(ana.slice(80, 84), ' 1.0');
  assert.equal(ana.slice(91, 99), '   2 w 1');
  assert.equal(lines[5].slice(101, 109), '0000 - H', 'Bruno ausente na rodada 2');
});

test('saída do bbpPairings: pares e bye', () => {
  assert.deepEqual(parsePairings('3\n4 1\n5 2\n3 0\n'), { pairs: [[4, 1], [5, 2]], bye: 3 });
  assert.throws(() => parsePairings('2\n1 2\n'));
});

test('motor: sem emparceiramento possível devolve no_pairing', { skip }, async () => {
  const history = new Map([
    ['a', [, { type: TYPE.PLAYED, opponent_uuid: 'b', color: 'w', points: 1 }]],
    ['b', [, { type: TYPE.PLAYED, opponent_uuid: 'a', color: 'b', points: 0 }]],
  ]);
  const result = await bbp.pair({
    name: 'T', rounds_number: 2, bye_points: 1, next_round: 2, history, absent: new Map(),
    players: [{ id: 1, uuid: 'a', name: 'A' }, { id: 2, uuid: 'b', name: 'B' }],
  });
  assert.deepEqual(result, { ok: 0, reason: 'no_pairing' });
});

async function playTournament(players_count, rounds) {
  const T = await createTournament(c, event.uuid, { rounds_number: rounds });
  const category_uuid = await defaultCategory(c, T);
  for (let i = 0; i < players_count; i++) {
    assert.equal((await c.players.create(null, T, { name: 'Jogador ' + String(i).padStart(2, '0'), category_uuid })).ok, 1);
  }
  await c.players.reorderPlayers(null, T);
  const names = new Map((await c.players.listFromTournament(null, T)).players.map(p => [p.uuid, p.name]));
  const all = [];
  for (let round = 1; round <= rounds; round++) {
    const g = await c.rounds.generateRound(null, T);
    assert.equal(g.ok, 1, g.message);
    const { pairings } = await c.pairings.listFromRound(null, g.data.uuid);
    all.push(pairings.map(p => names.get(p.player_a_uuid) + '-' + (p.player_b_uuid ? names.get(p.player_b_uuid) : 'bye')));
    for (const p of pairings) {
      if (!p.player_b_uuid) continue;
      // Resultado fixo pela mesa: brancas vencem nas mesas ímpares, empate nas pares.
      const draw = p.number % 2 === 0;
      await c.pairings.update(null, { ...p, player_a_result: draw ? 0.5 : 1, player_b_result: draw ? 0.5 : 0, player_a_wo: false, player_b_wo: false, have_result: true }, true);
    }
  }
  return all;
}

test('com o bbpPairings o emparceiramento é reproduzível (mesmos dados, mesmas rodadas)', { skip }, async () => {
  bbp.setEnabled(true);
  const first = await playTournament(9, 4);
  const second = await playTournament(9, 4);
  assert.deepEqual(first, second);
  // 1ª rodada do Sistema Holandês: metade de cima contra a de baixo, cores alternadas.
  assert.deepEqual(first[0].slice(0, 4), ['Jogador 00-Jogador 04', 'Jogador 05-Jogador 01', 'Jogador 02-Jogador 06', 'Jogador 07-Jogador 03']);
  assert.equal(first[0][4], 'Jogador 08-bye');
});

test('sem o motor da FIDE, a rodada sai com aviso para o árbitro', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 2 });
  const cat = await defaultCategory(c, T);
  for (const name of ['A', 'B', 'C', 'D']) await c.players.create(null, T, { name, category_uuid: cat });
  bbp.setEnabled(false);
  try {
    const g = await c.rounds.generateRound(null, T);
    assert.equal(g.ok, 1, g.message);
    assert.match(g.warning, /não é o Sistema Holandês/);
  } finally {
    bbp.setEnabled(true);
  }
});

test('com o motor da FIDE, a rodada sai sem aviso', { skip }, async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 2 });
  const cat = await defaultCategory(c, T);
  for (const name of ['A', 'B', 'C', 'D']) await c.players.create(null, T, { name, category_uuid: cat });
  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  assert.equal(g.warning, undefined);
});

test('TRF: cor do nº 1 na 1ª rodada', () => {
  const players = [{ uuid: 'a', name: 'A', id: 1 }, { uuid: 'b', name: 'B', id: 2 }];
  const base = { name: 'T', rounds_number: 3, bye_points: 1, players, history: new Map(), next_round: 1, absent: new Map() };
  assert.match(buildTrf(base), /^XXC white1$/m);
  assert.match(buildTrf({ ...base, initial_color: 'BLACK' }), /^XXC black1$/m);
});

async function firstRoundColors(initial_color) {
  const T = await createTournament(c, event.uuid, { rounds_number: 3, initial_color, ordering_sequence: ['FIDE_RATING'] });
  const cat = await defaultCategory(c, T);
  for (const [name, fide_rating] of [['A', 2000], ['B', 1900], ['C', 1800], ['D', 1700]]) {
    await c.players.create(null, T, { name, category_uuid: cat, fide_rating });
  }
  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  const pairings = (await c.pairings.listFromRound(null, g.data.uuid)).pairings;
  const board1 = pairings.find((p) => p.number === 1);
  return { T, g, white_on_board1: board1.player_a.name };
}

for (const engine of ['motor da FIDE', 'emparceiramento alternativo']) {
  test('cor inicial Negras: o nº 1 começa de Negras (' + engine + ')', { skip: (engine === 'motor da FIDE') ? skip : false }, async () => {
    bbp.setEnabled(engine === 'motor da FIDE');
    try {
      const black = await firstRoundColors('BLACK');
      assert.equal(black.white_on_board1, 'C', 'nº 3 de Brancas contra o nº 1');
      const white = await firstRoundColors('WHITE');
      assert.equal(white.white_on_board1, 'A');
    } finally {
      bbp.setEnabled(true);
    }
  });
}

test('cor inicial por sorteio: sorteada na 1ª rodada, gravada e avisada', async () => {
  const { T, g } = await firstRoundColors('RANDOM');
  const tournament = (await c.tournaments.get(null, T)).tournament;
  assert.ok(['WHITE', 'BLACK'].includes(tournament.initial_color));
  assert.match(g.info, /Sorteio da cor/);
  // Depois da 1ª rodada a cor inicial não muda mais.
  const r = await c.tournaments.update(null, T, { ...tournament, initial_color: (tournament.initial_color === 'WHITE') ? 'BLACK' : 'WHITE' });
  assert.equal(r.ok, 1, r.message);
  assert.equal((await c.tournaments.get(null, T)).tournament.initial_color, tournament.initial_color);
});
