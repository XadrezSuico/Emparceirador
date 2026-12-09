const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, handlers, model, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

async function createPlayers(tournament_uuid, n) {
  const category_uuid = await defaultCategory(c, tournament_uuid);
  for (let i = 0; i < n; i++) {
    const r = await c.players.create(null, tournament_uuid, { name: 'Jogador ' + i, category_uuid });
    assert.equal(r.ok, 1, r.message);
  }
}

// Lança resultados determinísticos (brancas vencem; a cada 4 mesas, empate).
async function fillResults(round_uuid) {
  const list = await c.pairings.listFromRound(null, round_uuid);
  assert.equal(list.ok, 1);
  for (const p of list.pairings) {
    if (p.is_bye) continue;
    const draw = p.sequence_number % 4 === 0;
    const r = await c.pairings.update(null, {
      ...p, player_a_result: draw ? 0.5 : 1, player_b_result: draw ? 0.5 : 0,
      player_a_wo: false, player_b_wo: false, have_result: true,
    }, true);
    assert.equal(r.ok, 1);
  }
  return list.pairings;
}

for (const [players, rounds] of [[4, 3], [9, 5], [12, 7]]) {
  test(`suíço completo: ${players} jogadores, ${rounds} rodadas, sem revanche e com classificação consistente`, async () => {
    const T = await createTournament(c, event.uuid, { rounds_number: rounds, tiebreaks: ['XZT_001', 'XZT_002', 'XZT_003', 'XZT_006', 'XZT_007'] });
    await createPlayers(T, players);
    const played = new Set();

    for (let round = 1; round <= rounds; round++) {
      const g = await c.rounds.generateRound(null, T);
      assert.equal(g.ok, 1, `rodada ${round}: ${g.message}`);
      const pairings = await fillResults(g.data.uuid);

      const seen = new Set();
      for (const p of pairings) {
        for (const u of [p.player_a_uuid, p.player_b_uuid].filter(Boolean)) {
          assert.ok(!seen.has(u), `jogador repetido na rodada ${round}`);
          seen.add(u);
        }
        if (p.player_b_uuid) {
          const key = [p.player_a_uuid, p.player_b_uuid].sort().join('|');
          assert.ok(!played.has(key), `revanche na rodada ${round}`);
          played.add(key);
        }
      }
      assert.equal(seen.size, players, `todos jogam a rodada ${round}`);
    }

    const first = await c.rounds.getByNumber(null, T, 1);
    assert.equal((await c.rounds.updateStandings(null, first.round.uuid)).ok, 1);
    const last = await c.rounds.getLastRound(null, T);
    const st = await c.standings.listFromRound(null, T, last.round.uuid);
    assert.equal(st.standings.length, players);
    // Colocações 1..n; quem empata em pontos e em todos os desempates divide a colocação.
    const by_place = [...st.standings].sort((a, b) => a.place - b.place);
    const values = (s) => JSON.stringify([s.points, ...s.tiebreaks.map((t) => t.value_order)]);
    by_place.forEach((s, i) => {
      if (s.place === i + 1) return;
      assert.ok(i > 0 && s.place === by_place[i - 1].place && values(s) === values(by_place[i - 1]), `colocação ${s.place} na posição ${i + 1}`);
    });
    assert.ok(st.standings.every((s) => s.tiebreaks.length === 5));
    const total = st.standings.reduce((sum, s) => sum + s.points, 0);
    assert.equal(total, (Math.floor(players / 2) + (players % 2)) * rounds, 'pontos = partidas + byes');
    for (let i = 1; i < st.standings.length; i++) assert.ok(st.standings[i - 1].points >= st.standings[i].points);
  });
}

test('2 jogadores que já se enfrentaram: devolve mensagem em vez de travar', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 1 });
  await createPlayers(T, 2);
  const g = await c.rounds.generateRound(null, T);
  await fillResults(g.data.uuid);
  const { tournament } = await c.tournaments.get(null, T);
  assert.equal((await c.tournaments.update(null, T, { ...tournament, rounds_number: 3 })).ok, 1);
  const r = await c.rounds.generateRound(null, T);
  assert.equal(r.ok, 0);
  assert.match(r.message, /Não foi possível emparceirar a rodada 2/);
  assert.match(r.message, /reduza o número de rodadas para 1/);
});

test('não emparceira nova rodada com resultados pendentes', async () => {
  const T = await createTournament(c, event.uuid);
  await createPlayers(T, 6);
  assert.equal((await c.rounds.generateRound(null, T)).ok, 1);
  const r = await c.rounds.generateRound(null, T);
  assert.equal(r.ok, 0);
  assert.match(r.message, /pendentes/);
});

test('desfazer a última rodada e emparceirar de novo', async () => {
  const T = await createTournament(c, event.uuid);
  await createPlayers(T, 6);
  await fillResults((await c.rounds.generateRound(null, T)).data.uuid);
  assert.equal((await c.rounds.generateRound(null, T)).ok, 1);
  assert.equal((await handlers['controller.rounds.unPairRound'](null, T, 2)).ok, 1);
  const again = await c.rounds.generateRound(null, T);
  assert.equal(again.ok, 1, again.message);
  assert.equal(again.data.number, 2);
});

function failPairingCreateAt(call_number) {
  const original = c.pairings.create;
  let calls = 0;
  c.pairings.create = async (...args) => (++calls === call_number ? undefined : original(...args));
  return () => { c.pairings.create = original; };
}

test('falha no meio da rodada suíça não deixa rodada gravada pela metade', async () => {
  const T = await createTournament(c, event.uuid);
  await createPlayers(T, 8);
  const restore = failPairingCreateAt(3);
  const r = await c.rounds.generateRound(null, T);
  restore();
  assert.equal(r.ok, 0);
  assert.match(r.message, /Nenhuma alteração/);
  assert.equal(await model('round.basic.model').count({ where: { tournamentUuid: T } }), 0);
  assert.equal((await c.rounds.generateRound(null, T)).ok, 1, 'deve funcionar depois da falha');
});

test('Schüring: falha numa rodada desfaz todas; depois gera todas as rodadas', async () => {
  const T = await createTournament(c, event.uuid, { tournament_type: 'SCHURING' });
  await createPlayers(T, 6);
  const Rounds = model('round.basic.model');

  const restore = failPairingCreateAt(8); // 3 mesas por rodada: rodada 3
  assert.equal((await c.rounds.generateRound(null, T)).ok, 0);
  restore();
  assert.equal(await Rounds.count({ where: { tournamentUuid: T } }), 0);

  const r = await c.rounds.generateRound(null, T);
  assert.equal(r.ok, 1, r.message);
  assert.equal(await Rounds.count({ where: { tournamentUuid: T } }), 5);
});

test('empatados em pontos e em todos os desempates dividem a colocação', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 3, tiebreaks: ['XZT_002'] });
  await createPlayers(T, 4);
  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  const list = await c.pairings.listFromRound(null, g.data.uuid);
  // Mesa 1 termina empatada; na mesa 2 as Brancas vencem.
  for (const p of list.pairings) {
    const [a, b] = (p.number === 1) ? [0.5, 0.5] : [1, 0];
    await c.pairings.update(null, { ...p, player_a_result: a, player_b_result: b, player_a_wo: false, player_b_wo: false, have_result: true }, true);
  }
  assert.equal((await c.rounds.updateStandings(null, g.data.uuid)).ok, 1);
  const st = await c.standings.listFromRoundNumber(null, T, 1);
  const places = st.standings.map((s) => [s.points, s.place, s.category_place]).sort((x, y) => x[1] - y[1]);
  // Buchholz depois da 1ª rodada: vencedor 0, empatados 0,5 cada, perdedor 1.
  assert.deepEqual(places.map((x) => x[1]), [1, 2, 2, 4]);
  assert.deepEqual(places.map((x) => x[2]), [1, 2, 2, 4]);
});
