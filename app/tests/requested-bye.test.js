const { test } = require('node:test');
const assert = require('node:assert/strict');
const requestedBye = require('../helpers/requested-bye.helper');

const T = { tournament_type: 'SWISS', rounds_number: 7, requested_bye_points: 0.5, requested_bye_max: 1, requested_bye_last_rounds: 2 };
const out = (points) => ({ status: false, points });

test('regulamento mudado no meio do torneio: jogador com byes antigos continua editável', () => {
  const rounds_out = { 1: out(0.5), 2: out(0.5) };
  assert.equal(requestedBye.validate(T, rounds_out, 3, rounds_out), null, 'nada novo: aceita');
  assert.match(requestedBye.validate(T, { ...rounds_out, 4: out(0.5) }, 3, rounds_out), /no máximo 1/);
  assert.match(requestedBye.validate(T, { 6: out(0.5) }, 3, {}), /últimas rodadas/);
});

test('ao emparceirar, o bye pedido segue o regulamento atual', () => {
  assert.equal(requestedBye.pointsAtPairing(T, { 2: out(0.5) }, 2), 0.5);
  assert.equal(requestedBye.pointsAtPairing(T, { 1: out(0.5), 3: out(0.5) }, 3), 0, 'acima do máximo');
  assert.equal(requestedBye.pointsAtPairing(T, { 7: out(0.5) }, 7), 0, 'última rodada bloqueada');
  assert.equal(requestedBye.pointsAtPairing(T, { 3: out(0) }, 3), 0);
  assert.equal(requestedBye.pointsAtPairing({ ...T, requested_bye_max: 0, requested_bye_last_rounds: 0 }, { 7: out(1) }, 7), 1);
});
