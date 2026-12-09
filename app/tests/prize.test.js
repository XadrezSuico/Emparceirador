const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const prizeHelper = require('../helpers/prize.helper');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

const SUB = { uuid: 'sub', name: 'Sub-14', abbr: 'S14', prizes: 2 };
const ABS = { uuid: 'abs', name: 'Absoluto', abbr: 'ABS', prizes: 0 };
function s(place, name, points, category) {
  return { place, points, player: { uuid: name, name }, category };
}
const standings = [
  s(1, 'Ana', 5, ABS), s(2, 'Bia', 4.5, SUB), s(3, 'Caio', 4, ABS),
  s(4, 'Davi', 4, SUB), s(4, 'Eva', 4, SUB), s(6, 'Fábio', 3, SUB),
];

test('prêmio único: premiado na geral sai da lista da categoria e o seguinte sobe', () => {
  const r = prizeHelper.build({ standings, categories: [ABS, SUB], general_prizes: 2, prize_policy: 'ONE_PRIZE' });
  assert.deepEqual(r.general.map((w) => w.player.name), ['Ana', 'Bia']);
  assert.equal(r.categories.length, 1, 'categoria sem prêmios não aparece');
  assert.deepEqual(r.categories[0].winners.map((w) => w.player.name), ['Davi', 'Eva']);
  assert.ok(r.categories[0].winners.every((w) => w.tied), 'colocação dividida sinalizada');
  assert.equal(r.general[0].tied, false);
});

test('prêmios acumulados: o premiado na geral também leva o da categoria', () => {
  const r = prizeHelper.build({ standings, categories: [SUB], general_prizes: 2, prize_policy: 'ACCUMULATE' });
  assert.equal(r.policy, 'ACCUMULATE');
  assert.deepEqual(r.categories[0].winners.map((w) => w.player.name), ['Bia', 'Davi']);
});

test('categoria com menos jogadores que prêmios e geral sem prêmios', () => {
  const r = prizeHelper.build({ standings, categories: [{ ...SUB, prizes: 10 }], general_prizes: 0 });
  assert.equal(r.general.length, 0);
  assert.equal(r.categories[0].winners.length, 4);
});

test('premiação do torneio pela classificação da rodada', async () => {
  const c = await bootstrap();
  const event = await createEvent();
  const T = await createTournament(c, event.uuid, { rounds_number: 1 });
  const cat = await defaultCategory(c, T);
  const sub = await c.categories.create(null, T, { name: 'Sub-14', abbr: 'S14', prizes: 1 });
  assert.equal(sub.ok, 1);
  const subs = (await c.categories.listFromTournament(null, T)).categories;
  const sub_uuid = subs.find((x) => x.abbr === 'S14').uuid;
  assert.equal(subs.find((x) => x.abbr === 'S14').prizes, 1);
  for (const [name, fide_rating, category_uuid] of [['Ana', 2000, cat], ['Bia', 1900, sub_uuid], ['Caio', 1800, cat], ['Davi', 1700, sub_uuid]]) {
    await c.players.create(null, T, { name, category_uuid, fide_rating });
  }
  const t = (await c.tournaments.get(null, T)).tournament;
  assert.equal((await c.tournaments.update(null, T, { ...t, general_prizes: 1, prize_policy: 'ONE_PRIZE' })).ok, 1);
  const g = await c.rounds.generateRound(null, T);
  for (const p of (await c.pairings.listFromRound(null, g.data.uuid)).pairings) {
    await c.pairings.update(null, { ...p, player_a_result: 1, player_b_result: 0, have_result: true }, true);
  }
  const r = await c.standings.prizes(null, T, 1);
  assert.equal(r.ok, 1);
  assert.equal(r.prizes.general.length, 1);
  const general_name = r.prizes.general[0].player.name;
  const sub_winners = r.prizes.categories.find((x) => x.category.uuid === sub_uuid).winners;
  assert.equal(sub_winners.length, 1);
  assert.notEqual(sub_winners[0].player.name, general_name);
  assert.ok(['Bia', 'Davi'].includes(sub_winners[0].player.name));
});
