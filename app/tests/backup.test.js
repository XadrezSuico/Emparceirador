// Gravação segura do arquivo do evento e cópias automáticas de segurança.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { bootstrap, handlers, model, createEvent, createTournament, defaultCategory } = require('./helpers/setup');
const { writeFileAtomic } = require('../helpers/safe-write.helper');

let c;
let exporter;

before(async () => {
  c = await bootstrap();
  exporter = require('../controllers/import-export.controller');
});

const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xz-teste-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('gravação segura: várias gravações seguidas terminam com a última, inteira, sem temporário', async () => {
  const file = path.join(tmpDir(), 'evento.xadrezsuico-json');
  const writes = [];
  for (let i = 0; i < 30; i++) {
    // Conteúdos de tamanhos diferentes: com fs.writeFile sobreposto, sobravam restos do maior.
    writes.push(writeFileAtomic(file, JSON.stringify({ i, pad: 'x'.repeat((30 - i) * 100) })));
  }
  await Promise.all(writes);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).i, 29);
  assert.equal(fs.existsSync(file.concat('.tmp')), false);
});

async function swiss(names, name, rounds = 3) {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: rounds, name });
  const cat = await defaultCategory(c, t);
  for (const name of names) await c.players.create(null, t, { name, category_uuid: cat });
  return { event, t };
}

async function finishRound(round_uuid) {
  for (const p of (await c.pairings.listFromRound(null, round_uuid)).pairings.filter((x) => !x.is_bye)) {
    await c.pairings.update(null, { ...p, player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: false, have_result: true }, true);
  }
}

test('exportação: pedidos sobrepostos terminam com o estado mais recente do banco', async () => {
  const { event, t } = await swiss(['A', 'B', 'C', 'D'], 'Torneio Exportação');
  const file = path.join(tmpDir(), 'evento.xadrezsuico-json');
  await model('event.basic.model').update({ file_path: file }, { where: { uuid: event.uuid } });
  const g = await c.rounds.generateRound(null, t);
  assert.equal(g.ok, 1, g.message);
  const pairings = (await c.pairings.listFromRound(null, g.data.uuid)).pairings;

  const runs = [];
  for (const p of pairings) {
    await c.pairings.update(null, { ...p, player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: false, have_result: true }, true);
    runs.push(exporter.export_event(event.uuid));
  }
  await Promise.all(runs);
  await exporter.export_event(event.uuid);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const round = saved.event.tournaments[0].rounds[0];
  assert.equal(round.pairings.filter((p) => p.have_result).length, pairings.length, 'todos os resultados no arquivo');
});

function backups() {
  return fs.readdirSync(process.env.XZ_BACKUP_DIR);
}

test('cópia automática a cada rodada e antes de desfazer; a cópia do evento pode ser importada', async () => {
  const { event, t } = await swiss(['Ana', 'Bia', 'Caio', 'Duda', 'Edu'], 'Aberto Relâmpago');
  const original_path = path.join(tmpDir(), 'original.xadrezsuico-json');
  await model('event.basic.model').update({ file_path: original_path }, { where: { uuid: event.uuid } });

  const r1 = await c.rounds.generateRound(null, t);
  assert.equal(r1.ok, 1, r1.message);
  await finishRound(r1.data.uuid);
  const r2 = await c.rounds.generateRound(null, t);
  assert.equal(r2.ok, 1, r2.message);

  const mine = (moment, ext) => backups().filter((f) => f.includes('Aberto-Relampago_'.concat(moment)) && f.endsWith(ext));
  assert.equal(mine('rodada-1', '.xadrezsuico-json').length, 1);
  assert.equal(mine('rodada-2', '.xadrezsuico-json').length, 1);
  assert.equal(mine('rodada-1', '.sqlite').length, 1);
  assert.equal(mine('rodada-2', '.sqlite').length, 1);

  // A cópia da rodada 2 tem a rodada 1 com resultados e a rodada 2 recém-emparceirada.
  const snapshot_file = path.join(process.env.XZ_BACKUP_DIR, mine('rodada-2', '.xadrezsuico-json')[0]);
  const snapshot = JSON.parse(fs.readFileSync(snapshot_file, 'utf8'));
  assert.equal(snapshot.restore_file_path, original_path);
  const rounds = snapshot.event.tournaments[0].rounds.sort((a, b) => a.number - b.number);
  assert.deepEqual(rounds.map((r) => r.number), [1, 2]);
  assert.equal(rounds[0].pairings.filter((p) => !p.is_bye && p.have_result).length, 2);
  assert.equal(rounds[1].pairings.filter((p) => !p.is_bye && p.have_result).length, 0);

  // Cópia do banco: um SQLite válido, com as duas rodadas.
  const Sequelize = require('sequelize');
  const copy = new Sequelize({ dialect: 'sqlite', storage: path.join(process.env.XZ_BACKUP_DIR, mine('rodada-2', '.sqlite')[0]), logging: false });
  const [rows] = await copy.query("SELECT COUNT(*) AS n FROM rounds WHERE tournamentUuid = '".concat(t, "'"));
  assert.equal(rows[0].n, 2);
  await copy.close();

  // Desfazer a rodada 2 guarda antes uma cópia.
  assert.equal((await handlers['controller.rounds.unPairRound'](null, t, 2)).ok, 1);
  assert.equal(mine('antes-de-desfazer-rodada-2', '.xadrezsuico-json').length, 1);

  // Restaurar: importar a cópia no lugar do evento atual (que ficou sem a rodada 2).
  await new Promise((resolve, reject) => {
    exporter.setEvents({ handle: (channel, fn) => { if (channel === 'controller.import-export.import_event') exporter._import = fn; }, addListener() {} });
    resolve();
  });
  await exporter._import(null, snapshot_file, { is_replace_confirmed: true });
  await new Promise((r) => setTimeout(r, 1500));
  const restored = (await c.rounds.listFromTournament(null, t)).rounds.map((r) => r.number).sort();
  assert.deepEqual(restored, [1, 2], 'rodada 2 de volta');
  const ev = await c.events.get(null, event.uuid);
  assert.equal(ev.event.file_path, original_path, 'volta a gravar no local original');
});

test('arquivo do evento: mesas iguais às da listagem completa (mesmos campos e valores)', async () => {
  const { event, t } = await swiss(['P1', 'P2', 'P3', 'P4', 'P5'], 'Torneio Conferência');
  const r1 = await c.rounds.generateRound(null, t);
  await finishRound(r1.data.uuid);
  const r2 = await c.rounds.generateRound(null, t);
  const file = await exporter.buildEventFile(event.uuid);
  const PairingsDTO = require('../dto/pairing.dto');
  for (const round of file.event.tournaments[0].rounds) {
    const full = (await c.pairings.listFromRound(null, round.uuid)).pairings;
    const expected = [];
    for (const p of full) expected.push(await PairingsDTO.convertToFile(p));
    assert.deepEqual(round.pairings, expected);
  }
  assert.ok(r2.ok === 1);
});

test('importação: arquivo corrompido, arquivo errado e falha no meio dão erro e não gravam nada', async () => {
  exporter.setEvents({ handle: (channel, fn) => { if (channel === 'controller.import-export.import_event') exporter._import = fn; }, addListener() {} });
  const Events = model('event.basic.model');
  const count = () => Events.count();

  const broken = path.join(tmpDir(), 'quebrado.xadrezsuico-json');
  fs.writeFileSync(broken, '{"event": {"uuid": "x", "tourn');
  let before = await count();
  let r = await exporter._import(null, broken, {});
  assert.equal(r.ok, 0);
  assert.match(r.message, /corrompido/);
  assert.equal(await count(), before);

  const wrong = path.join(tmpDir(), 'errado.xadrezsuico-json');
  fs.writeFileSync(wrong, JSON.stringify({ hello: 'world' }));
  r = await exporter._import(null, wrong, {});
  assert.equal(r.ok, 0);
  assert.match(r.message, /não é um evento/);

  // Evento válido, mas um jogador do arquivo falha ao gravar: nada fica importado.
  const { event } = await swiss(['Ana', 'Bia', 'Caio'], 'Torneio Importado');
  const file = await exporter.buildEventFile(event.uuid);
  await c.events.remove(null, event.uuid);
  const valid = path.join(tmpDir(), 'valido.xadrezsuico-json');
  fs.writeFileSync(valid, JSON.stringify(file));
  const players = require('../controllers/player.controller');
  const original = players.import;
  players.import = async (...args) => (args[2].name === 'Bia') ? { ok: 0, error: 1, message: 'falha simulada' } : original(...args);
  before = await count();
  try {
    r = await exporter._import(null, valid, {});
  } finally {
    players.import = original;
  }
  assert.equal(r.ok, 0);
  assert.match(r.message, /jogador "Bia"/);
  assert.equal(await count(), before, 'nenhum evento importado pela metade');

  // Sem a falha, o mesmo arquivo é importado.
  r = await exporter._import(null, valid, {});
  assert.equal(r.ok, 1, r.message);
  assert.equal(await count(), before + 1);
});

test('importação mantém os números iniciais e as rodadas habilitadas do arquivo', async () => {
  exporter.setEvents({ handle: (channel, fn) => { if (channel === 'controller.import-export.import_event') exporter._import = fn; }, addListener() {} });
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: 3, ordering_sequence: ['FIDE_RATING'], name: 'Torneio Números' });
  const cat = await defaultCategory(c, t);
  // Inscritos do mais fraco para o mais forte: a 1ª rodada inverte a numeração.
  for (const [name, fide_rating] of [['Ana', 1000], ['Bia', 1200], ['Caio', 1400], ['Davi', 1600]]) {
    await c.players.create(null, t, { name, category_uuid: cat, fide_rating });
  }
  const g = await c.rounds.generateRound(null, t);
  assert.equal(g.ok, 1, g.message);
  await finishRound(g.data.uuid);
  const ana = (await c.players.listFromTournament(null, t)).players.find((p) => p.name === 'Ana');
  assert.equal((await c.players.withdraw(null, ana.uuid)).ok, 1);
  const numbers = async () => Object.fromEntries((await c.players.listFromTournament(null, t)).players.map((p) => [p.name, p.start_number]));
  const before = await numbers();
  assert.deepEqual(before, { Davi: 1, Caio: 2, Bia: 3, Ana: 4 });

  const file = path.join(tmpDir(), 'numeros.xadrezsuico-json');
  fs.writeFileSync(file, JSON.stringify(await exporter.buildEventFile(event.uuid)));
  const r = await exporter._import(null, file, { is_replace_confirmed: true });
  assert.equal(r.ok, 1, r.message);
  assert.deepEqual(await numbers(), before);
  const ana_after = (await c.players.listFromTournament(null, t)).players.find((p) => p.name === 'Ana');
  assert.equal(ana_after.rounds_out[2].status, false, 'retirada mantida');
  const g2 = await c.rounds.generateRound(null, t);
  assert.equal(g2.ok, 1, g2.message);
  const absent = (await c.pairings.listFromRound(null, g2.data.uuid)).pairings.find((p) => p.player_a_uuid === ana.uuid);
  assert.equal(absent.bye_type, 'ABSENT');
});
