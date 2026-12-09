const { test } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');
const { wrapIpcMain } = require('../helpers/ipc.helper');

function fakeIpcMain() {
  const ipc = new EventEmitter();
  ipc.handlers = {};
  ipc.handle = (channel, handler) => { ipc.handlers[channel] = handler; };
  ipc.removeHandler = () => {};
  return ipc;
}

test('wrapper do IPC: exceção e retorno vazio viram { ok: 0, message }', async () => {
  const log = console.log; console.log = () => {};
  const ipc = fakeIpcMain();
  const safe = wrapIpcMain(ipc, ['controller.import-export.']);
  safe.handle('ok', async () => ({ ok: 1 }));
  safe.handle('throws', async () => { throw new Error('boom'); });
  safe.handle('empty', async () => undefined);
  safe.handle('controller.import-export.dialog', async () => undefined);

  assert.deepEqual(await ipc.handlers.ok({}), { ok: 1 });
  const thrown = await ipc.handlers.throws({});
  assert.equal(thrown.ok, 0);
  assert.match(thrown.message, /boom/);
  assert.equal((await ipc.handlers.empty({})).ok, 0);
  assert.equal(await ipc.handlers['controller.import-export.dialog']({}), undefined);
  console.log = log;
});

test('wrapper do IPC: listeners continuam no ipcMain original', () => {
  const ipc = fakeIpcMain();
  const safe = wrapIpcMain(ipc);
  let received = null;
  safe.addListener('evento', (value) => { received = value; });
  safe.emit('evento', 42);
  assert.equal(received, 42);
  assert.equal(ipc.listenerCount('evento'), 1);
});
