const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, model, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

let c;

before(async () => {
  c = await bootstrap();
});

test('apagar evento remove torneios, jogadores, rodadas, emparceiramentos e classificação', async () => {
  const event = await createEvent();
  const other = await createEvent();
  for (const ev of [event, other]) {
    const T = await createTournament(c, ev.uuid);
    const category_uuid = await defaultCategory(c, T);
    for (let i = 0; i < 5; i++) {
      assert.equal((await c.players.create(null, T, { name: 'Jogador ' + i, category_uuid })).ok, 1);
    }
    const g = await c.rounds.generateRound(null, T);
    assert.equal(g.ok, 1, g.message);
  }
  const counts = async () => {
    const out = {};
    for (const m of ['event', 'tournament', 'category', 'player', 'round', 'pairing', 'standing']) {
      out[m] = await model(m + '.basic.model').count();
    }
    return out;
  };
  const before_delete = await counts();

  const r = await c.events.remove(null, event.uuid);
  assert.equal(r && r.ok, 1, r && r.message);

  const after = await counts();
  // Sobra exatamente o outro evento.
  for (const [m, n] of Object.entries(before_delete)) {
    assert.equal(after[m], n / 2, m);
  }
});
