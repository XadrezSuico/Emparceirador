// Datas digitadas na tela (DD/MM/AAAA): nascimento do jogador e período do evento.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, handlers } = require('./helpers/setup');
const dateHelper = require('../helpers/date.helper');

before(async () => {
  await bootstrap();
});

test('parseBr: em branco, válida, incompleta e inexistente', () => {
  assert.deepEqual(dateHelper.parseBr('', 'Data'), { ok: 1, sql: null });
  assert.deepEqual(dateHelper.parseBr(null, 'Data'), { ok: 1, sql: null });
  assert.deepEqual(dateHelper.parseBr('05/03/2026', 'Data'), { ok: 1, sql: '2026-03-05' });
  assert.deepEqual(dateHelper.parseBr('5/3/2026', 'Data'), { ok: 1, sql: '2026-03-05' });
  assert.match(dateHelper.parseBr('12/05', 'Data').message, /incompleta/);
  assert.match(dateHelper.parseBr('12/05/20', 'Data').message, /incompleta/);
  assert.match(dateHelper.parseBr('31/02/2026', 'Data').message, /inexistente/);
  assert.match(dateHelper.parseBr('00/01/2026', 'Data').message, /inexistente/);
  assert.match(dateHelper.parseBr('01/13/2026', 'Data').message, /inexistente/);
  assert.match(dateHelper.parseBr('01/01/1850', 'Data').message, /inexistente/);
});

test('nascimento no futuro é recusado', () => {
  const now = new Date(2026, 11, 10);
  assert.equal(dateHelper.validateBorndate('10/12/2026', now).ok, 1);
  assert.match(dateHelper.validateBorndate('11/12/2026', now).message, /futuro/);
});

test('evento: data final antes da inicial, data incompleta e datas em branco', async () => {
  const create = handlers['controller.events.create'];
  const base = { name: 'Aberto', place: 'Rio Branco', time_control: 'RPD' };

  let r = await create(null, { ...base, date_start: '10/12/2025', date_finish: '10/12/2024' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /anterior à data inicial/);

  r = await create(null, { ...base, date_start: '10/12', date_finish: '10/12/2026' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /Data inicial incompleta/);

  r = await create(null, { ...base, date_start: '12/12/2026', date_finish: '12/12/2026' });
  assert.equal(r.ok, 1);
  const event = (await handlers['controller.events.get'](null, r.data.uuid)).event;
  assert.equal(event.date_start, '12/12/2026');

  // Editar também confere.
  const bad = await handlers['controller.events.update'](null, { ...event, date_finish: '11/12/2026' });
  assert.equal(bad.ok, 0);
  assert.match(bad.message, /anterior/);
  assert.equal((await handlers['controller.events.update'](null, { ...event, date_finish: '13/12/2026' })).ok, 1);
  assert.equal((await handlers['controller.events.get'](null, r.data.uuid)).event.date_finish, '13/12/2026');

  // Datas em branco continuam permitidas (como antes).
  assert.equal((await create(null, { ...base, date_start: '', date_finish: '' })).ok, 1);
});
