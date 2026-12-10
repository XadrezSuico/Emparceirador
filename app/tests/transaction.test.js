const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, handlers, model, createEvent, createTournament, defaultCategory } = require('./helpers/setup');
const { withTransaction, inTransaction, afterCommit } = require('../db/transaction');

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

async function roundsCount(tournament_uuid) {
  return model('round.basic.model').count({ where: { tournamentUuid: tournament_uuid } });
}

test('withTransaction grava tudo quando ok é 1', async () => {
  const T = await createTournament(c, event.uuid);
  const r = await withTransaction(async () => {
    assert.equal(inTransaction(), true);
    await c.rounds.create(null, T, { number: 1 });
    await c.rounds.create(null, T, { number: 2 });
    return { ok: 1, error: 0 };
  });
  assert.equal(r.ok, 1);
  assert.equal(inTransaction(), false);
  assert.equal(await roundsCount(T), 2);
});

test('withTransaction desfaz tudo quando devolve ok 0 ou lança exceção', async () => {
  const T = await createTournament(c, event.uuid);

  const r = await withTransaction(async () => {
    await c.rounds.create(null, T, { number: 1 });
    return { ok: 0, error: 1, message: 'falhou' };
  });
  assert.deepEqual(r, { ok: 0, error: 1, message: 'falhou' });
  assert.equal(await roundsCount(T), 0);

  await assert.rejects(withTransaction(async () => {
    await c.rounds.create(null, T, { number: 1 });
    throw new Error('quebrou');
  }), /quebrou/);
  assert.equal(await roundsCount(T), 0);
});

test('withTransaction aninhado faz parte da transação de fora', async () => {
  const T = await createTournament(c, event.uuid);
  const r = await withTransaction(async () => {
    const inner = await withTransaction(async () => {
      await c.rounds.create(null, T, { number: 1 });
      return { ok: 1, error: 0 };
    });
    assert.equal(inner.ok, 1);
    return { ok: 0, error: 1 };
  });
  assert.equal(r.ok, 0);
  assert.equal(await roundsCount(T), 0, 'a falha de fora desfaz o que o aninhado gravou');
});

test('afterCommit: adia para depois do commit, uma vez por chave, e não roda no rollback', async () => {
  const calls = [];
  assert.equal(afterCommit('x', () => calls.push('fora')), false, 'fora de transação não adia');

  await withTransaction(async () => {
    assert.equal(afterCommit('a', () => calls.push({ a: inTransaction() })), true);
    assert.equal(afterCommit('a', () => calls.push('repetido')), true);
    afterCommit('b', () => calls.push('b'));
    assert.deepEqual(calls, []);
    return { ok: 1 };
  });
  assert.deepEqual(calls, [{ a: false }, 'b'], 'roda depois do commit, já fora da transação');

  calls.length = 0;
  await withTransaction(async () => {
    afterCommit('c', () => calls.push('c'));
    return { ok: 0 };
  });
  assert.deepEqual(calls, []);
});

test('desemparceirar com falha no meio mantém a rodada inteira', async () => {
  const T = await createTournament(c, event.uuid);
  await createPlayers(T, 6);
  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  const Pairings = model('pairing.basic.model');
  const Standings = model('standing.basic.model');
  const pairings_before = await Pairings.count({ where: { roundUuid: g.data.uuid } });
  const standings_before = await Standings.count({ where: { roundUuid: g.data.uuid } });
  assert.ok(pairings_before > 0 && standings_before > 0);

  // Apaga a classificação e os emparceiramentos, e falha ao apagar a rodada.
  const Rounds = model('round.basic.model');
  const destroy = Rounds.destroy;
  Rounds.destroy = async () => { throw new Error('falha simulada'); };
  let r;
  try {
    r = await handlers['controller.rounds.unPairRound'](null, T, 1);
  } finally {
    Rounds.destroy = destroy;
  }
  assert.notEqual(r && r.ok, 1);
  assert.equal(await roundsCount(T), 1);
  assert.equal(await Pairings.count({ where: { roundUuid: g.data.uuid } }), pairings_before);
  assert.equal(await Standings.count({ where: { roundUuid: g.data.uuid } }), standings_before);

  const ok = await handlers['controller.rounds.unPairRound'](null, T, 1);
  assert.equal(ok.ok, 1, ok.message);
  assert.equal(await roundsCount(T), 0);
});

test('reordenar jogadores com falha no meio mantém os números antigos', async () => {
  const T = await createTournament(c, event.uuid);
  await createPlayers(T, 4);
  assert.equal((await c.players.reorderPlayers(null, T)).ok, 1);
  const Players = model('player.basic.model');
  const numbers = async () => (await Players.findAll({ where: { tournamentUuid: T }, order: [['name', 'ASC']] })).map(p => p.start_number);
  const before = await numbers();
  assert.deepEqual([...before].sort(), [1, 2, 3, 4]);

  const update = Players.update;
  let calls = 0;
  Players.update = async (...args) => {
    if (++calls === 3) throw new Error('falha simulada');
    return update.apply(Players, args);
  };
  try {
    const r = await c.players.reorderPlayers(null, T);
    assert.notEqual(r && r.ok, 1);
  } finally {
    Players.update = update;
  }
  assert.deepEqual(await numbers(), before);
});
