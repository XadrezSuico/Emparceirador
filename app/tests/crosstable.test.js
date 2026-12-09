const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

async function setResult(p, a, b, wo = {}) {
  const r = await c.pairings.update(null, { ...p, player_a_result: a, player_b_result: b, player_a_wo: !!wo.a, player_b_wo: !!wo.b, have_result: true }, true);
  assert.equal(r.ok, 1);
}

test('tabela cruzada do suíço: posição do adversário, cor e resultado; bye, W.O. e ausência', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 3, tiebreaks: ['XZT_002'] });
  const cat = await defaultCategory(c, T);
  for (const [name, fide_rating] of [['Ana', 2000], ['Bia', 1900], ['Caio', 1800], ['Davi', 1700], ['Eva', 1600]]) {
    await c.players.create(null, T, { name, category_uuid: cat, fide_rating, title: name === 'Ana' ? 'FM' : null, federation: 'BRA' });
  }
  // Rodada 1: Brancas vencem; mesa 2 por W.O. (Negras ausentes).
  const g1 = await c.rounds.generateRound(null, T);
  const r1 = (await c.pairings.listFromRound(null, g1.data.uuid)).pairings;
  const games1 = r1.filter((p) => !p.is_bye);
  await setResult(games1[0], 1, 0);
  await setResult(games1[1], 1, 0, { b: true });

  const ct = await c.standings.crosstable(null, T, 1);
  assert.equal(ct.ok, 1, ct.message);
  const table = ct.crosstable;
  assert.equal(table.type, 'SWISS');
  assert.deepEqual(table.columns, [1]);
  assert.equal(table.rows.length, 5);
  const row = (name) => table.rows.find((r) => r.name === name);
  const place = (name) => row(name).rank;
  // Partida normal: posição do adversário, cor e resultado.
  const a = games1[0].player_a.name, b = games1[0].player_b.name;
  assert.deepEqual(row(a).cells[0], { text: String(place(b)), color: 'b', result: '1', kind: 'game' });
  assert.deepEqual(row(b).cells[0], { text: String(place(a)), color: 'p', result: '0', kind: 'game' });
  // W.O.
  assert.equal(row(games1[1].player_a.name).cells[0].result, '+');
  assert.equal(row(games1[1].player_b.name).cells[0].result, '-');
  // Bye do emparceiramento.
  const bye = r1.find((p) => p.is_bye).player_a.name;
  assert.deepEqual(row(bye).cells[0], { text: 'bye', result: '1', kind: 'bye' });
  assert.equal(row('Ana').title, 'FM');
  assert.equal(row('Ana').rating, 2000);
  // Linhas na ordem da classificação.
  assert.deepEqual(table.rows.map((r) => r.place), [...table.rows.map((r) => r.place)].sort((x, y) => x - y));
});

test('tabela cruzada do Schüring: grade jogador x jogador com X na diagonal', async () => {
  const T = await createTournament(c, event.uuid, { tournament_type: 'SCHURING', rounds_number: null, tiebreaks: ['XZT_006'] });
  const cat = await defaultCategory(c, T);
  for (const name of ['Ana', 'Bia', 'Caio', 'Davi']) await c.players.create(null, T, { name, category_uuid: cat });
  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  for (let round = 1; round <= 3; round++) {
    const rd = await c.rounds.getByNumber(null, T, round);
    for (const p of (await c.pairings.listFromRound(null, rd.round.uuid)).pairings.filter((x) => !x.is_bye)) {
      await setResult(p, 0.5, 0.5);
    }
  }
  const rd3 = await c.rounds.getByNumber(null, T, 3);
  await c.rounds.updateStandings(null, rd3.round.uuid);
  const ct = (await c.standings.crosstable(null, T, 3)).crosstable;
  assert.equal(ct.type, 'SCHURING');
  assert.equal(ct.rows.length, 4);
  ct.rows.forEach((r, i) => {
    assert.equal(r.cells.length, 4);
    assert.equal(r.cells[i].text, 'X');
    r.cells.forEach((cell, j) => { if (j !== i) assert.equal(cell.text, '½'); });
  });
});

test('empatados em tudo dividem a colocação, mas o adversário é identificado pelo # da linha', () => {
  const crosstable = require('../helpers/crosstable.helper');
  const player = (uuid) => ({ uuid, name: uuid, start_number: uuid.charCodeAt(0) - 96 });
  const standings = [
    { place: 1, points: 1, player: player('a') }, { place: 1, points: 1, player: player('b') },
    { place: 3, points: 0, player: player('c') }, { place: 3, points: 0, player: player('d') },
  ];
  const pairings = [
    { round_number: 1, player_a_uuid: 'a', player_b_uuid: 'c', player_a_result: 1, player_b_result: 0, have_result: true },
    { round_number: 1, player_a_uuid: 'd', player_b_uuid: 'b', player_a_result: 0, player_b_result: 1, have_result: true },
  ];
  const table = crosstable.build({ tournament_type: 'SWISS', standings, pairings, round_count: 1 });
  assert.deepEqual(table.rows.map((r) => r.rank), [1, 2, 3, 4]);
  assert.equal(table.rows[0].cells[0].text, '3');
  assert.equal(table.rows[1].cells[0].text, '4');
});
