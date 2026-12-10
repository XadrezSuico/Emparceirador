const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, createEvent, createTournament, defaultCategory, model } = require('./helpers/setup');
const baku = require('../helpers/baku.helper');
const { buildTrf } = require('../helpers/trf.helper');
const bbp = require('../helpers/bbp-pairings.helper');

const skip = bbp.executablePath() !== null ? false : 'bbpPairings não disponível neste sistema';

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

test('Baku: tamanho do grupo de cima (GA) = 2 × ⌈N/4⌉', () => {
  assert.equal(baku.groupASize(161), 82); // exemplo da FIDE
  assert.equal(baku.groupASize(12), 6);
  assert.equal(baku.groupASize(10), 6);
  assert.equal(baku.groupASize(8), 4);
  assert.equal(baku.groupASize(0), 0);
});

test('Baku: 9 rodadas → 5 aceleradas, 1 ponto virtual nas rodadas 1-3 e ½ nas 4-5 (exemplo da FIDE)', () => {
  assert.equal(baku.acceleratedRounds(9), 5);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9].map(r => baku.virtualPoints(r, 9)), [1, 1, 1, 0.5, 0.5, 0, 0]);
  assert.deepEqual([1, 2, 3, 4].map(r => baku.virtualPoints(r, 7)), [1, 1, 0.5, 0.5]);
  assert.deepEqual([1, 2, 3].map(r => baku.virtualPoints(r, 5)), [1, 1, 0.5]);
});

test('Baku: tabela de pontos virtuais só para o GA e só em torneio acelerado', () => {
  const players = [1, 2, 3, 4, 5].map(n => ({ uuid: 'p' + n, start_number: n }));
  const t = { tournament_type: 'SWISS', acceleration: 'BAKU', acceleration_ga_size: 2, rounds_number: 9 };
  const table = baku.accelerationTable(t, players, 4);
  assert.deepEqual([...table.keys()], ['p1', 'p2']);
  assert.deepEqual(table.get('p1'), [1, 1, 1, 0.5]);
  assert.equal(baku.accelerationTable({ ...t, acceleration: 'NONE' }, players, 4).size, 0);
  // Depois das rodadas aceleradas não há linha XXA.
  assert.equal(baku.accelerationTable(t, players, 0).size, 0);
});

test('TRF interno: linha XXA no formato do JaVaFo/bbpPairings', () => {
  const players = [{ uuid: 'a', id: 1, name: 'A' }, { uuid: 'b', id: 2, name: 'B' }];
  const trf = buildTrf({
    name: 'T', rounds_number: 5, bye_points: 1, players, history: new Map(), next_round: 2, absent: new Map(),
    acceleration: new Map([['a', [1, 0.5]]]),
  });
  assert.ok(trf.split('\n').includes('XXA    1  1.0  0.5'), trf);
  assert.ok(!trf.includes('XXA    2'));
});

async function createPlayers(T, n) {
  const category_uuid = await defaultCategory(c, T);
  for (let i = 0; i < n; i++) {
    const r = await c.players.create(null, T, { name: 'Jogador ' + String(i + 1).padStart(2, '0'), category_uuid });
    assert.equal(r.ok, 1, r.message);
  }
}

async function roundPairings(round_uuid) {
  const list = await c.pairings.listFromRound(null, round_uuid);
  assert.equal(list.ok, 1);
  return list.pairings;
}

async function fillResults(round_uuid) {
  const pairings = await roundPairings(round_uuid);
  for (const p of pairings) {
    if (p.is_bye || !p.player_b_uuid) continue;
    const r = await c.pairings.update(null, { ...p, player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: false, have_result: true }, true);
    assert.equal(r.ok, 1);
  }
  return pairings;
}

async function startNumbers(T) {
  const players = (await c.players.listFromTournament(null, T)).players;
  return new Map(players.map(p => [p.uuid, Number(p.start_number)]));
}

for (const engine of ['bbpPairings', 'emparceiramento próprio']) {
  test(`Baku com ${engine}: 1ª rodada dentro de cada grupo; torneio completo sem revanche`, { skip: engine === 'bbpPairings' && skip }, async () => {
    bbp.setEnabled(engine === 'bbpPairings');
    try {
      const T = await createTournament(c, event.uuid, { rounds_number: 7, acceleration: 'BAKU' });
      await createPlayers(T, 12);

      const g1 = await c.rounds.generateRound(null, T);
      assert.equal(g1.ok, 1, g1.message);
      assert.match(g1.info || '', /Baku.*1 a 6/);
      const t = (await c.tournaments.get(null, T)).tournament;
      assert.equal(t.acceleration, 'BAKU');
      assert.equal(t.acceleration_ga_size, 6);

      const numbers = await startNumbers(T);
      const round1 = await roundPairings(g1.data.uuid);
      for (const p of round1) {
        const a = numbers.get(p.player_a_uuid);
        const b = numbers.get(p.player_b_uuid);
        assert.equal(a <= 6, b <= 6, `1ª rodada: ${a} × ${b} cruza os grupos`);
      }
      // Mesas do GA primeiro (pontuação de emparceiramento maior).
      assert.ok(numbers.get(round1[0].player_a_uuid) <= 6 && numbers.get(round1[0].player_b_uuid) <= 6);
      await fillResults(g1.data.uuid);

      const played = new Set(round1.map(p => [p.player_a_uuid, p.player_b_uuid].sort().join('|')));
      for (let round = 2; round <= 7; round++) {
        const g = await c.rounds.generateRound(null, T);
        assert.equal(g.ok, 1, `rodada ${round}: ${g.message}`);
        for (const p of await fillResults(g.data.uuid)) {
          if (!p.player_b_uuid) continue;
          const key = [p.player_a_uuid, p.player_b_uuid].sort().join('|');
          assert.ok(!played.has(key), `revanche na rodada ${round}`);
          played.add(key);
        }
      }

      // Pontos virtuais não entram na classificação: 6 partidas por rodada, 1 ponto cada.
      const last = await c.rounds.getLastRound(null, T);
      assert.equal((await c.rounds.updateStandings(null, last.round.uuid)).ok, 1);
      const st = await c.standings.listFromRound(null, T, last.round.uuid);
      assert.equal(st.standings.reduce((sum, s) => sum + s.points, 0), 6 * 7);
    } finally {
      bbp.setEnabled(true);
    }
  });
}

test('Baku com bbpPairings: na 2ª rodada os vencedores do GB não enfrentam os vencedores do GA', { skip }, async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 7, acceleration: 'BAKU' });
  await createPlayers(T, 16);
  const g1 = await c.rounds.generateRound(null, T);
  assert.equal(g1.ok, 1, g1.message);
  const winners = new Set((await fillResults(g1.data.uuid)).map(p => p.player_a_uuid));
  const numbers = await startNumbers(T);

  // Pontuação de emparceiramento na 2ª rodada: vencedor do GA 2, perdedor do GA 1,
  // vencedor do GB 1, perdedor do GB 0. Os 4 vencedores do GA jogam entre si.
  const g2 = await c.rounds.generateRound(null, T);
  assert.equal(g2.ok, 1, g2.message);
  for (const p of await roundPairings(g2.data.uuid)) {
    const ga_winner = (u) => numbers.get(u) <= 8 && winners.has(u);
    assert.equal(ga_winner(p.player_a_uuid), ga_winner(p.player_b_uuid), 'vencedor do GA contra quem não é');
  }
});

test('Baku: depois da 1ª rodada a aceleração não muda e quem entra depois fica no grupo de baixo', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 5, acceleration: 'BAKU' });
  await createPlayers(T, 8);
  const g1 = await c.rounds.generateRound(null, T);
  assert.equal(g1.ok, 1, g1.message);

  const t = (await c.tournaments.get(null, T)).tournament;
  assert.equal((await c.tournaments.update(null, T, { ...t, acceleration: 'NONE' })).ok, 1);
  const after = (await c.tournaments.get(null, T)).tournament;
  assert.equal(after.acceleration, 'BAKU');
  assert.equal(after.acceleration_ga_size, 4);

  const late_player = await c.players.create(null, T, { name: 'Inscrito depois', category_uuid: await defaultCategory(c, T) });
  assert.equal(late_player.ok, 1, late_player.message);
  const late = (await c.players.listFromTournament(null, T)).players.find(p => Number(p.start_number) === 9);
  assert.ok(late);
  assert.equal(baku.inGroupA(late, after.acceleration_ga_size), false);
});

test('Baku: mudar o número de rodadas depois da 1ª não muda o plano de pontos virtuais', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 9, acceleration: 'BAKU' });
  await createPlayers(T, 12);
  const g1 = await c.rounds.generateRound(null, T);
  assert.equal(g1.ok, 1, g1.message);
  const t = (await c.tournaments.get(null, T)).tournament;
  assert.equal(t.acceleration_rounds, 9);
  assert.equal((await c.tournaments.update(null, T, { ...t, rounds_number: 7 })).ok, 1);
  const after = (await c.tournaments.get(null, T)).tournament;
  assert.equal(after.rounds_number, 7);
  assert.equal(after.acceleration_rounds, 9);
  const players = (await c.players.listFromTournament(null, T)).players;
  // Plano de 9 rodadas: 1 ponto nas rodadas 1-3 (com 7 seriam só 1-2).
  assert.deepEqual(baku.accelerationTable(after, players, 4).values().next().value, [1, 1, 1, 0.5]);
});

test('Baku com emparceiramento próprio: na 1ª rodada a cor segue o nº de emparceiramento também no grupo de baixo', async () => {
  bbp.setEnabled(false);
  try {
    const T = await createTournament(c, event.uuid, { rounds_number: 7, acceleration: 'BAKU' });
    await createPlayers(T, 12);
    const g1 = await c.rounds.generateRound(null, T);
    assert.equal(g1.ok, 1, g1.message);
    const numbers = await startNumbers(T);
    const boards = (await roundPairings(g1.data.uuid)).map(p => [numbers.get(p.player_a_uuid), numbers.get(p.player_b_uuid)]);
    // GA: 1-4, 5-2, 3-6; GB: 7-10, 11-8, 9-12 (ímpar de cima de Brancas).
    assert.deepEqual(boards, [[1, 4], [5, 2], [3, 6], [7, 10], [11, 8], [9, 12]]);
  } finally {
    bbp.setEnabled(true);
  }
});

test('sem aceleração, a 1ª rodada continua 1ª metade × 2ª metade', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 5 });
  await createPlayers(T, 8);
  const g1 = await c.rounds.generateRound(null, T);
  assert.equal(g1.ok, 1, g1.message);
  const t = (await c.tournaments.get(null, T)).tournament;
  assert.equal(t.acceleration, 'NONE');
  assert.equal(t.acceleration_ga_size, 0);
  const numbers = await startNumbers(T);
  for (const p of await roundPairings(g1.data.uuid)) {
    assert.equal(Math.abs(numbers.get(p.player_a_uuid) - numbers.get(p.player_b_uuid)), 4);
  }
});

test('Schüring em turno e returno: 5 jogadores, 10 rodadas, cada par joga duas vezes', async () => {
  const T = await createTournament(c, event.uuid, { tournament_type: 'SCHURING', double_round_robin: true });
  await createPlayers(T, 5);
  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  const Rounds = model('round.basic.model');
  const rounds = await Rounds.findAll({ where: { tournamentUuid: T }, order: [['number', 'ASC']] });
  assert.equal(rounds.length, 10);
  const meetings = new Map();
  for (const round of rounds) {
    for (const p of await roundPairings(round.uuid)) {
      if (!p.player_b_uuid) continue;
      const key = [p.player_a_uuid, p.player_b_uuid].sort().join('|');
      meetings.set(key, [...(meetings.get(key) || []), p.player_a_uuid]);
    }
  }
  assert.equal(meetings.size, 10);
  for (const whites of meetings.values()) {
    assert.equal(whites.length, 2);
    assert.notEqual(whites[0], whites[1]);
  }
});

// GA ímpar na 1ª rodada (alguém do GA ausente): o último do GA desce e, pela
// regra holandesa, enfrenta o primeiro do GB. Os dois motores devem concordar.
test('1ª rodada com ausente (Baku com GA ímpar e sem aceleração): o emparceiramento próprio dá as mesmas mesas e cores que o bbpPairings', { skip }, async () => {
  const boardsWith = async (engine, absent_number, acceleration) => {
    bbp.setEnabled(engine === 'bbpPairings');
    try {
      const T = await createTournament(c, event.uuid, { rounds_number: 7, acceleration });
      await createPlayers(T, 20);
      const players = (await c.players.listFromTournament(null, T)).players;
      const absent = players.find(p => Number(p.start_number) === absent_number);
      assert.equal((await c.players.update(null, { ...absent, rounds_out: { 1: { status: false, points: 0 } } })).ok, 1);
      const g1 = await c.rounds.generateRound(null, T);
      assert.equal(g1.ok, 1, g1.message);
      const numbers = await startNumbers(T);
      return (await roundPairings(g1.data.uuid)).filter(p => p.player_b_uuid)
        .map(p => numbers.get(p.player_a_uuid) + '-' + numbers.get(p.player_b_uuid))
        .sort();
    } finally {
      bbp.setEnabled(true);
    }
  };
  for (const acceleration of ['BAKU', 'NONE']) {
    for (const absent_number of [3, 10, 15]) {
      assert.deepEqual(await boardsWith('emparceiramento próprio', absent_number, acceleration), await boardsWith('bbpPairings', absent_number, acceleration), acceleration + ', ausente: nº ' + absent_number);
    }
  }
});

test('Baku: a última rodada nunca é acelerada, mesmo se o número de rodadas cair depois da 1ª', () => {
  const t = { tournament_type: 'SWISS', acceleration: 'BAKU', acceleration_ga_size: 2, acceleration_rounds: 9, rounds_number: 4 };
  const players = [{ uuid: 'a', start_number: 1 }, { uuid: 'b', start_number: 3 }];
  // Plano de 9 rodadas: 1, 1, 1, ½, ½; com o torneio reduzido a 4, a 4ª (última) fica sem.
  assert.deepEqual(baku.accelerationTable(t, players, 4).get('a'), [1, 1, 1, 0]);
  assert.equal(baku.accelerationTable(t, players, 4).has('b'), false);
  assert.equal(baku.playerVirtualPoints({ ...t, rounds_number: 9 }, players[0], 4), 0.5);
});
