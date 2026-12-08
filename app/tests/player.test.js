const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, model, createEvent, createTournament } = require('./helpers/setup');

let c;
let T;

before(async () => {
  c = await bootstrap();
  const event = await createEvent();
  T = await createTournament(c, event.uuid);
});

test('salva jogador sem categoria (categoria vazia vira null)', async () => {
  const r = await c.players.create(null, T, { name: 'Sem Categoria', category_uuid: '' });
  assert.equal(r.ok, 1, r.message);
  const p = await c.players.get(null, r.data.uuid);
  assert.equal(p.player.category_uuid, null);
});

test('recusa nome vazio com mensagem', async () => {
  const r = await c.players.create(null, T, { name: '   ', category_uuid: '' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /nome/i);
});

test('recusa categoria inexistente com mensagem (sem retornar undefined)', async () => {
  const r = await c.players.create(null, T, { name: 'Categoria Fantasma', category_uuid: '00000000-0000-0000-0000-000000000000' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /categoria/i);
});

test('recusa nome repetido no mesmo torneio, ignorando espaços e maiúsculas', async () => {
  assert.equal((await c.players.create(null, T, { name: 'Ana Souza', category_uuid: '' })).ok, 1);
  for (const name of ['Ana Souza', '  ana   SOUZA ']) {
    const r = await c.players.create(null, T, { name, category_uuid: '' });
    assert.equal(r.ok, 0, name);
    assert.match(r.message, /Já existe um jogador/);
  }
  // acentos continuam diferenciando
  assert.equal((await c.players.create(null, T, { name: 'Âna Souza', category_uuid: '' })).ok, 1);
});

test('permite o mesmo nome em outro torneio', async () => {
  const event = await createEvent();
  const other = await createTournament(c, event.uuid);
  assert.equal((await c.players.create(null, other, { name: 'Ana Souza', category_uuid: '' })).ok, 1);
});

test('edição recusa nome de outro jogador, mas aceita manter o próprio nome', async () => {
  const r = await c.players.create(null, T, { name: 'Bruno Lima', category_uuid: '' });
  const bruno = (await c.players.get(null, r.data.uuid)).player;
  assert.equal((await c.players.update(null, { ...bruno, name: 'ana souza' })).ok, 0);
  assert.equal((await c.players.update(null, { ...bruno, name: 'Bruno Lima' })).ok, 1);
});

test('número inicial não se repete depois de excluir um jogador', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid);
  const ids = [];
  for (const name of ['A', 'B', 'C']) ids.push((await c.players.create(null, t, { name, category_uuid: '' })).data.uuid);
  await c.players.remove(null, ids[1], true);
  await c.players.create(null, t, { name: 'D', category_uuid: '' });
  const numbers = (await c.players.listFromTournament(null, t)).players.map((p) => p.start_number);
  assert.equal(new Set(numbers).size, numbers.length, 'números: ' + numbers.join(','));
});

test('reordenar funciona mesmo com nomes repetidos antigos no banco', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid);
  await c.players.create(null, t, { name: 'Carlos', category_uuid: '' });
  const Players = model('player.basic.model');
  await Players.create({ name: 'Carlos', tournamentUuid: t, start_number: 99 }); // dado legado
  assert.equal((await c.players.reorderPlayers(null, t)).ok, 1);
  const numbers = (await c.players.listFromTournament(null, t)).players.map((p) => p.start_number).sort();
  assert.deepEqual(numbers, [1, 2]);
});

test('jogador com nome repetido antigo ainda pode ter outros dados editados', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid);
  await c.players.create(null, t, { name: 'Daniel', category_uuid: '' });
  const Players = model('player.basic.model');
  const legacy = await Players.create({ name: 'Daniel', tournamentUuid: t, start_number: 2 }); // dado legado
  const player = (await c.players.get(null, legacy.uuid)).player;
  const r = await c.players.update(null, { ...player, club: { uuid: '', name: 'Clube Novo' } });
  assert.equal(r.ok, 1, r.message);
});
