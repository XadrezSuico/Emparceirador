const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, model, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

let c;
let T;
let CAT;

before(async () => {
  c = await bootstrap();
  const event = await createEvent();
  T = await createTournament(c, event.uuid);
  CAT = await defaultCategory(c, T);
});

// Cria um torneio novo e devolve [torneio, categoria padrão].
async function newTournament() {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid);
  return [t, await defaultCategory(c, t)];
}

test('torneio novo já nasce com a categoria "Absoluto"', async () => {
  const list = await c.categories.listFromTournament(null, T);
  assert.deepEqual(list.categories.map((x) => x.name), ['Absoluto']);
});

test('ensureDefault cria "Absoluto" em torneio antigo sem categoria e não duplica', async () => {
  const [t, cat] = await newTournament();
  assert.equal((await c.categories.remove(null, cat)).ok, 1);
  assert.equal((await c.categories.ensureDefaultCategory(null, t)).created, true);
  assert.equal((await c.categories.ensureDefaultCategory(null, t)).created, false);
  assert.equal((await c.categories.listFromTournament(null, t)).categories.length, 1);
});

test('categoria é obrigatória no cadastro', async () => {
  const r = await c.players.create(null, T, { name: 'Sem Categoria', category_uuid: '' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /Selecione a categoria/);
});

test('recusa categoria de outro torneio', async () => {
  const [, other_cat] = await newTournament();
  const r = await c.players.create(null, T, { name: 'Categoria Alheia', category_uuid: other_cat });
  assert.equal(r.ok, 0);
  assert.match(r.message, /não existe neste torneio/);
});

test('salva jogador com categoria', async () => {
  const r = await c.players.create(null, T, { name: 'Com Categoria', category_uuid: CAT });
  assert.equal(r.ok, 1, r.message);
  assert.equal((await c.players.get(null, r.data.uuid)).player.category_uuid, CAT);
});

test('edição exige categoria (inclusive para jogador antigo sem categoria)', async () => {
  const Players = model('player.basic.model');
  const legacy = await Players.create({ name: 'Antigo Sem Categoria', tournamentUuid: T, start_number: 50 });
  const player = (await c.players.get(null, legacy.uuid)).player;
  assert.equal((await c.players.update(null, { ...player, category_uuid: '' })).ok, 0);
  assert.equal((await c.players.update(null, { ...player, category_uuid: CAT })).ok, 1);
});

test('não apaga categoria com jogadores, mas apaga categoria vazia', async () => {
  const sub10 = await c.categories.create(null, T, { name: 'Sub-10', abbr: 'S10' });
  assert.equal((await c.players.create(null, T, { name: 'Criança', category_uuid: sub10.data.uuid })).ok, 1);
  const blocked = await c.categories.remove(null, sub10.data.uuid);
  assert.equal(blocked.ok, 0);
  assert.match(blocked.message, /1 jogador está nela/);

  const empty = await c.categories.create(null, T, { name: 'Sub-8', abbr: 'S08' });
  assert.equal((await c.categories.remove(null, empty.data.uuid)).ok, 1);
});

test('recusa categoria sem nome', async () => {
  const r = await c.categories.create(null, T, { name: '  ', abbr: 'X' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /nome da categoria/);
});

test('recusa nome vazio com mensagem', async () => {
  const r = await c.players.create(null, T, { name: '   ', category_uuid: CAT });
  assert.equal(r.ok, 0);
  assert.match(r.message, /nome/i);
});

test('recusa nome repetido no mesmo torneio, ignorando espaços e maiúsculas', async () => {
  assert.equal((await c.players.create(null, T, { name: 'Ana Souza', category_uuid: CAT })).ok, 1);
  for (const name of ['Ana Souza', '  ana   SOUZA ']) {
    const r = await c.players.create(null, T, { name, category_uuid: CAT });
    assert.equal(r.ok, 0, name);
    assert.match(r.message, /Já existe um jogador/);
  }
  // acentos continuam diferenciando
  assert.equal((await c.players.create(null, T, { name: 'Âna Souza', category_uuid: CAT })).ok, 1);
});

test('permite o mesmo nome em outro torneio', async () => {
  const [t, cat] = await newTournament();
  assert.equal((await c.players.create(null, t, { name: 'Ana Souza', category_uuid: cat })).ok, 1);
});

test('edição recusa nome de outro jogador, mas aceita manter o próprio nome', async () => {
  const r = await c.players.create(null, T, { name: 'Bruno Lima', category_uuid: CAT });
  const bruno = (await c.players.get(null, r.data.uuid)).player;
  assert.equal((await c.players.update(null, { ...bruno, name: 'ana souza' })).ok, 0);
  assert.equal((await c.players.update(null, { ...bruno, name: 'Bruno Lima' })).ok, 1);
});

test('número inicial não se repete depois de excluir um jogador', async () => {
  const [t, cat] = await newTournament();
  const ids = [];
  for (const name of ['A', 'B', 'C']) ids.push((await c.players.create(null, t, { name, category_uuid: cat })).data.uuid);
  await c.players.remove(null, ids[1], true);
  await c.players.create(null, t, { name: 'D', category_uuid: cat });
  const numbers = (await c.players.listFromTournament(null, t)).players.map((p) => p.start_number);
  assert.equal(new Set(numbers).size, numbers.length, 'números: ' + numbers.join(','));
});

test('reordenar funciona mesmo com nomes repetidos antigos no banco', async () => {
  const [t, cat] = await newTournament();
  await c.players.create(null, t, { name: 'Carlos', category_uuid: cat });
  const Players = model('player.basic.model');
  await Players.create({ name: 'Carlos', tournamentUuid: t, categoryUuid: cat, start_number: 99 }); // dado legado
  assert.equal((await c.players.reorderPlayers(null, t)).ok, 1);
  const numbers = (await c.players.listFromTournament(null, t)).players.map((p) => p.start_number).sort();
  assert.deepEqual(numbers, [1, 2]);
});

test('jogador com nome repetido antigo ainda pode ter outros dados editados', async () => {
  const [t, cat] = await newTournament();
  await c.players.create(null, t, { name: 'Daniel', category_uuid: cat });
  const Players = model('player.basic.model');
  const legacy = await Players.create({ name: 'Daniel', tournamentUuid: t, categoryUuid: cat, start_number: 2 }); // dado legado
  const player = (await c.players.get(null, legacy.uuid)).player;
  const r = await c.players.update(null, { ...player, club: { uuid: '', name: 'Clube Novo' } });
  assert.equal(r.ok, 1, r.message);
});
