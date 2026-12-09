// Ajuste manual do emparceiramento pelo árbitro (inverter cores / trocar jogadores).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

let c;

before(async () => {
  c = await bootstrap();
});

async function swissWith(names, rounds = 3, overrides = {}) {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: rounds, ...overrides });
  const cat = await defaultCategory(c, t);
  for (const name of names) await c.players.create(null, t, { name, category_uuid: cat });
  const players = (await c.players.listFromTournament(null, t)).players;
  return { t, uuid: Object.fromEntries(players.map((p) => [p.name, p.uuid])), name: Object.fromEntries(players.map((p) => [p.uuid, p.name])) };
}

async function generate(t) {
  const g = await c.rounds.generateRound(null, t);
  assert.equal(g.ok, 1, g.message);
  return g.data;
}

async function boards(round_uuid) {
  return (await c.pairings.listFromRound(null, round_uuid)).pairings;
}

async function finish(round_uuid, a = 1, b = 0) {
  for (const p of (await boards(round_uuid)).filter((x) => !x.is_bye)) {
    const r = await c.pairings.update(null, { ...p, player_a_result: a, player_b_result: b, player_a_wo: false, player_b_wo: false, have_result: true }, true);
    assert.equal(r.ok, 1);
  }
}

async function roundPoints(t, round_uuid) {
  const st = (await c.standings.listFromRound(null, t, round_uuid)).standings;
  return Object.fromEntries(st.map((s) => [s.player.name, s.points]));
}

const adjust = (t, n, action, confirm = false) => c.rounds.adjustPairings(null, t, n, action, confirm);

test('inverter cores de uma mesa sem resultado', async () => {
  const { t } = await swissWith(['A', 'B', 'C', 'D']);
  const r1 = await generate(t);
  const [m1] = await boards(r1.uuid);
  const r = await adjust(t, 1, { type: 'SWAP_COLORS', pairing_uuid: m1.uuid });
  assert.equal(r.ok, 1, r.message);
  const [after] = await boards(r1.uuid);
  assert.equal(after.player_a_uuid, m1.player_b_uuid);
  assert.equal(after.player_b_uuid, m1.player_a_uuid);
  assert.equal(after.number, m1.number);
});

test('inverter cores com resultado: o resultado acompanha os jogadores', async () => {
  const { t, name } = await swissWith(['A', 'B', 'C', 'D']);
  const r1 = await generate(t);
  await finish(r1.uuid, 1, 0);
  const [m1] = await boards(r1.uuid);
  const winner = name[m1.player_a_uuid];
  assert.equal((await adjust(t, 1, { type: 'SWAP_COLORS', pairing_uuid: m1.uuid })).ok, 1);
  const [after] = await boards(r1.uuid);
  assert.equal(name[after.player_b_uuid], winner);
  assert.equal(after.player_b_result, 1);
  assert.equal(after.player_a_result, 0);
  assert.equal((await roundPoints(t, r1.uuid))[winner], 1, 'quem venceu continua com o ponto');
});

test('trocar jogadores entre duas mesas', async () => {
  const { t } = await swissWith(['A', 'B', 'C', 'D', 'E', 'F']);
  const r1 = await generate(t);
  const [m1, m2] = await boards(r1.uuid);
  const r = await adjust(t, 1, { type: 'SWAP_PLAYERS', player_x_uuid: m1.player_b_uuid, player_y_uuid: m2.player_b_uuid });
  assert.equal(r.ok, 1, r.message);
  const [n1, n2] = await boards(r1.uuid);
  assert.deepEqual([n1.player_a_uuid, n1.player_b_uuid], [m1.player_a_uuid, m2.player_b_uuid]);
  assert.deepEqual([n2.player_a_uuid, n2.player_b_uuid], [m2.player_a_uuid, m1.player_b_uuid]);
});

test('trocar com quem está de bye: o bye e os pontos mudam de dono', async () => {
  const { t, name } = await swissWith(['A', 'B', 'C', 'D', 'E']);
  const r1 = await generate(t);
  const list = await boards(r1.uuid);
  const bye = list.find((p) => p.is_bye);
  const m1 = list.find((p) => !p.is_bye);
  const old_bye = name[bye.player_a_uuid], new_bye = name[m1.player_a_uuid];
  assert.equal((await roundPoints(t, r1.uuid))[old_bye], 1);

  const r = await adjust(t, 1, { type: 'SWAP_PLAYERS', player_x_uuid: bye.player_a_uuid, player_y_uuid: m1.player_a_uuid });
  assert.equal(r.ok, 1, r.message);
  const after = await boards(r1.uuid);
  assert.equal(name[after.find((p) => p.is_bye).player_a_uuid], new_bye);
  assert.equal(after.find((p) => p.uuid === m1.uuid).player_a_uuid, bye.player_a_uuid);
  const pts = await roundPoints(t, r1.uuid);
  assert.equal(pts[new_bye], 1);
  assert.equal(pts[old_bye], 0);
});

test('recusa trocar jogador de mesa com resultado, rodada antiga, mesma mesa e ausente', async () => {
  const { t, uuid } = await swissWith(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  const r1 = await generate(t);
  const [m1, m2] = await boards(r1.uuid);
  await c.pairings.update(null, { ...m1, player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: false, have_result: true }, true);

  let r = await adjust(t, 1, { type: 'SWAP_PLAYERS', player_x_uuid: m1.player_b_uuid, player_y_uuid: m2.player_b_uuid });
  assert.equal(r.ok, 0);
  assert.match(r.message, /já tem resultado/);
  assert.equal((await boards(r1.uuid))[1].player_b_uuid, m2.player_b_uuid, 'nada mudou');

  r = await adjust(t, 1, { type: 'SWAP_PLAYERS', player_x_uuid: m2.player_a_uuid, player_y_uuid: m2.player_b_uuid });
  assert.match(r.message, /mesma mesa/);

  await finish(r1.uuid);
  // G ausente na rodada 2.
  const g = (await c.players.get(null, uuid.G)).player;
  assert.equal((await c.players.update(null, { ...g, rounds_out: { 2: { status: false, points: 0 } } })).ok, 1);
  const r2 = await generate(t);
  const absent = (await boards(r2.uuid)).find((p) => p.bye_type === 'ABSENT');
  assert.ok(absent, 'há mesa de ausente');
  const other = (await boards(r2.uuid)).find((p) => !p.is_bye);
  r = await adjust(t, 2, { type: 'SWAP_PLAYERS', player_x_uuid: absent.player_a_uuid, player_y_uuid: other.player_a_uuid });
  assert.match(r.message, /ausente/);

  r = await adjust(t, 1, { type: 'SWAP_COLORS', pairing_uuid: m2.uuid });
  assert.match(r.message, /rodada mais recente/);
});

test('revanche: pede confirmação, não grava sem ela e grava com ela', async () => {
  const { t, name } = await swissWith(['A', 'B', 'C', 'D']);
  const r1 = await generate(t);
  await finish(r1.uuid, 0.5, 0.5);
  const [p1] = await boards(r1.uuid);
  const r2 = await generate(t);
  const list = await boards(r2.uuid);
  // Junta na mesma mesa os dois que já jogaram na rodada 1.
  const board_x = list.find((p) => p.player_a_uuid === p1.player_a_uuid || p.player_b_uuid === p1.player_a_uuid);
  const partner = (board_x.player_a_uuid === p1.player_a_uuid) ? board_x.player_b_uuid : board_x.player_a_uuid;
  const action = { type: 'SWAP_PLAYERS', player_x_uuid: partner, player_y_uuid: p1.player_b_uuid };

  let r = await adjust(t, 2, action);
  assert.equal(r.ok, 0);
  assert.equal(r.needs_confirmation, 1);
  assert.ok(r.warnings.some((w) => w.includes('já se enfrentaram na rodada 1')), r.warnings.join(' / '));
  assert.ok(r.warnings.some((w) => w.includes(name[p1.player_a_uuid]) && w.includes(name[p1.player_b_uuid])));
  assert.deepEqual((await boards(r2.uuid)).map((p) => p.player_b_uuid), list.map((p) => p.player_b_uuid), 'nada gravado');

  r = await adjust(t, 2, action, true);
  assert.equal(r.ok, 1, r.message);
  const rematch = (await boards(r2.uuid)).find((p) => [p.player_a_uuid, p.player_b_uuid].sort().join() === [p1.player_a_uuid, p1.player_b_uuid].sort().join());
  assert.ok(rematch, 'revanche gravada por decisão do árbitro');
});

test('segundo bye para o mesmo jogador pede confirmação', async () => {
  const { t } = await swissWith(['A', 'B', 'C', 'D', 'E']);
  const r1 = await generate(t);
  const first_bye = (await boards(r1.uuid)).find((p) => p.is_bye).player_a_uuid;
  await finish(r1.uuid);
  const r2 = await generate(t);
  const list = await boards(r2.uuid);
  const bye = list.find((p) => p.is_bye);
  assert.notEqual(bye.player_a_uuid, first_bye);
  const r = await adjust(t, 2, { type: 'SWAP_PLAYERS', player_x_uuid: bye.player_a_uuid, player_y_uuid: first_bye });
  assert.equal(r.needs_confirmation, 1);
  assert.ok(r.warnings.some((w) => /já recebeu bye/.test(w)), r.warnings.join(' / '));
});

test('a rodada seguinte respeita o emparceiramento ajustado', async () => {
  const { t } = await swissWith(['A', 'B', 'C', 'D', 'E', 'F'], 3);
  const r1 = await generate(t);
  const [m1, m2] = await boards(r1.uuid);
  assert.equal((await adjust(t, 1, { type: 'SWAP_PLAYERS', player_x_uuid: m1.player_b_uuid, player_y_uuid: m2.player_b_uuid })).ok, 1);
  await finish(r1.uuid, 0.5, 0.5);
  const played = new Set((await boards(r1.uuid)).map((p) => [p.player_a_uuid, p.player_b_uuid].sort().join()));
  for (const n of [2, 3]) {
    const r = await generate(t);
    for (const p of await boards(r.uuid)) {
      const key = [p.player_a_uuid, p.player_b_uuid].sort().join();
      assert.ok(!played.has(key), 'sem revanche na rodada '.concat(String(n)));
      played.add(key);
    }
    await finish(r.uuid, 0.5, 0.5);
  }
});

test('Schüring não tem ajuste manual', async () => {
  const { t } = await swissWith(['A', 'B', 'C', 'D'], 3, { tournament_type: 'SCHURING' });
  const r1 = await generate(t);
  const [m1] = await boards(r1.uuid);
  const r = await adjust(t, 1, { type: 'SWAP_COLORS', pairing_uuid: m1.uuid });
  assert.equal(r.ok, 0);
  assert.match(r.message, /suíço/);
});

test('aviso de cor: 3ª vez seguida de Brancas; líder dispensado na última rodada', () => {
  const manual = require('../helpers/manual-pairing.helper');
  const played = (round, color, opponent_uuid) => ({ round, type: 'PLAYED', points: 1, opponent_uuid, color });
  const history = new Map([
    ['X', [undefined, played(1, 'w', 'P'), played(2, 'w', 'Q')]],
    ['Z', [undefined, played(1, 'b', 'R'), played(2, 'w', 'S')]],
  ]);
  const names = new Map([['X', 'Xavier'], ['Z', 'Zeca']]);
  const board = [{ number: 4, player_a_uuid: 'X', player_b_uuid: 'Z', is_bye: false }];
  const list = manual.warnings(board, history, names);
  assert.equal(list.length, 1);
  assert.match(list[0], /^Mesa 4: Xavier jogaria de Brancas pela 3ª vez seguida/);
  assert.deepEqual(manual.warnings(board, history, names, new Set(['X'])), []);
  // Na última rodada (3 de 3), com a exceção ligada, quem tem mais de 50% é dispensado.
  assert.ok(manual.colorExemptUuids(history, 3, 3, true).has('X'));
  assert.equal(manual.colorExemptUuids(history, 3, 3, false).size, 0);
});
