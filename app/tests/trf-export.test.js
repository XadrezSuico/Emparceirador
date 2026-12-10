const { test } = require('node:test');
const assert = require('node:assert/strict');
const trfExport = require('../helpers/trf-export.helper');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

// Colunas a partir de 1, como no manual do TRF.
const col = (line, from, to) => line.slice(from - 1, to);

test('linha de jogador nas colunas do TRF16, sem acentos', () => {
  const standings = [
    { place: 1, points: 1, player: { uuid: 'a', start_number: 1, name: 'João Ávila', sex: 'M', title: 'FM', fide_rating: 2105, federation: 'BRA', fide_id: 2100000, borndate: '05/03/1990' } },
    { place: 2, points: 0, player: { uuid: 'b', start_number: 2, name: 'Bia', sex: 'F', title: 'WCM', fide_rating: 0 } },
  ];
  const pairings = [{ round_number: 1, player_a_uuid: 'a', player_b_uuid: 'b', player_a_result: 1, player_b_result: 0, have_result: true }];
  const text = trfExport.build({
    tournament: { name: 'Aberto', rounds_number: 1, bye_points: 1, event: { name: 'Festival', place: 'Rio Branco', date_start: '12/12/2026', date_finish: '12/12/2026', time_control: 'RPD' } },
    standings, pairings, round_count: 1, options: { federation: 'bra', chief_arbiter: 'Árbitro Chefe' },
  });
  const lines = text.split('\r\n');
  assert.equal(lines[0], '012 Festival - Aberto');
  assert.ok(lines.includes('022 Rio Branco'));
  assert.ok(lines.includes('032 BRA'));
  assert.ok(lines.includes('042 2026/12/12'));
  assert.ok(lines.includes('062 2'));
  assert.ok(lines.includes('072 1'));
  assert.ok(lines.includes('102 Arbitro Chefe'));
  assert.ok(lines.includes('122 Rapid'));
  const a = lines.find((l) => l.startsWith('001    1'));
  assert.equal(col(a, 10, 13), 'm FM');
  assert.equal(col(a, 15, 47).trimEnd(), 'Avila, Joao', 'nome no formato da FIDE: Sobrenome, Nome');
  assert.equal(col(a, 49, 52), '2105');
  assert.equal(col(a, 54, 56), 'BRA');
  assert.equal(col(a, 58, 68), '    2100000');
  assert.equal(col(a, 70, 79), '1990/03/05');
  assert.equal(col(a, 81, 84), ' 1.0');
  assert.equal(col(a, 86, 89), '   1');
  assert.equal(col(a, 92, 99), '   2 w 1');
  const b = lines.find((l) => l.startsWith('001    2'));
  assert.equal(col(b, 10, 13), 'wWCM');
  assert.equal(col(b, 49, 52).trim(), '');
  assert.equal(col(b, 92, 99), '   1 b 0');
  assert.ok(/^[\x00-\x7f]*$/.test(text), 'arquivo só com ASCII');
});

test('W.O., bye do emparceiramento, ausência e resultado pendente', () => {
  const number = new Map([['a', 1], ['b', 2]]);
  const wo = { round_number: 1, player_a_uuid: 'a', player_b_uuid: 'b', player_a_result: 1, player_b_result: 0, player_b_wo: true, have_result: true };
  assert.equal(trfExport.cell(wo, 'a', number, 1), '   2 w +');
  assert.equal(trfExport.cell(wo, 'b', number, 1), '   1 b -');
  const pab = { round_number: 2, player_a_uuid: 'a', player_a_result: 1, have_result: true, is_bye: true, bye_type: 'PAB' };
  assert.equal(trfExport.cell(pab, 'a', number, 1), '0000 - U');
  const half = { ...pab, bye_type: 'ABSENT', player_a_result: 0.5 };
  assert.equal(trfExport.cell(half, 'a', number, 1), '0000 - H');
  assert.equal(trfExport.cell(null, 'a', number, 1), '0000 - Z');
  assert.throws(() => trfExport.cell({ ...wo, have_result: false }, 'a', number, 1), /sem resultado/);
});

test('TRF do torneio pelo controller, com as rodadas jogadas', async () => {
  const c = await bootstrap();
  const event = await createEvent();
  const T = await createTournament(c, event.uuid, { rounds_number: 2 });
  const cat = await defaultCategory(c, T);
  for (const [name, fide_rating] of [['Ana', 2000], ['Bia', 1900], ['Caio', 1800]]) {
    await c.players.create(null, T, { name, category_uuid: cat, fide_rating, federation: 'BRA' });
  }
  const g = await c.rounds.generateRound(null, T);
  for (const p of (await c.pairings.listFromRound(null, g.data.uuid)).pairings) {
    if (!p.is_bye) await c.pairings.update(null, { ...p, player_a_result: 0.5, player_b_result: 0.5, have_result: true }, true);
  }
  const r = await c.standings.trf(null, T, 1, {});
  assert.equal(r.ok, 1, r.message);
  const players = r.trf.split('\r\n').filter((l) => l.startsWith('001'));
  assert.equal(players.length, 3);
  const codes = players.map((l) => col(l, 99, 99)).sort().join('');
  assert.equal(codes, '==U');
});

test('W.O. e bye que não valem 1 ponto (regulamento) vão como rodada sem jogar, para os códigos somarem os pontos', () => {
  const number = new Map([['a', 1], ['b', 2]]);
  const wo = { round_number: 1, player_a_uuid: 'a', player_b_uuid: 'b', player_a_result: 0.5, player_b_result: 0, player_b_wo: true, have_result: true };
  assert.equal(trfExport.cell(wo, 'a', number, 0.5), '0000 - H');
  assert.equal(trfExport.cell(wo, 'b', number, 0.5), '0000 - Z');
  const wo_zero = { ...wo, player_a_result: 0 };
  assert.equal(trfExport.cell(wo_zero, 'a', number, 1), '0000 - Z');
  assert.equal(trfExport.cell(wo_zero, 'b', number, 1), '0000 - Z');
  // W.O. dos dois lados: "-" para os dois, como antes (vale 0 no TRF).
  const double = { ...wo, player_a_result: 0, player_a_wo: true };
  assert.equal(trfExport.cell(double, 'a', number, 1), '   2 w -');
  // Bye do emparceiramento de ½ ou 0: H ou Z (U vale 1 no TRF).
  const pab = { round_number: 2, player_a_uuid: 'a', have_result: true, is_bye: true, bye_type: 'PAB' };
  assert.equal(trfExport.cell({ ...pab, player_a_result: 0.5 }, 'a', number, 0.5), '0000 - H');
  assert.equal(trfExport.cell({ ...pab, player_a_result: 0 }, 'a', number, 0), '0000 - Z');
  assert.equal(trfExport.cell({ ...pab, player_a_result: 1 }, 'a', number, 1), '0000 - U');
});

test('posição no TRF é única mesmo com colocação dividida', () => {
  const p = (uuid, n) => ({ uuid, start_number: n, name: uuid });
  const standings = [{ place: 1, points: 1, player: p('b', 2) }, { place: 1, points: 1, player: p('a', 1) }];
  const text = trfExport.build({ tournament: { name: 'T', rounds_number: 1, bye_points: 1 }, standings, pairings: [], round_count: 0 });
  const lines = text.split('\r\n').filter((l) => l.startsWith('001'));
  assert.deepEqual(lines.map((l) => col(l, 86, 89).trim()), ['2', '1']);
});
