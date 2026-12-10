const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const ratingList = require('../helpers/rating-list.helper');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

// Cabeçalho real da lista players_list_foa.txt (FIDE, 2026).
const FIDE_HEADER = 'ID Number      Name                                                         Fed Sex Tit  WTit OTit           FOA SRtng SGm SK RRtng RGm Rk BRtng BGm BK B-day Flag';
const FIDE_ROWS = [
  '1401815        Aagaard, Jacob                                               DEN M   GM                           2429  0   10 2502  0   10 2483  0   10 1973      ',
  '580001270      Abadi, Marcelo Machado                                       BRA M                                0     0   0  1650  0   40 0     0   0  2010      ',
  '2100001        Souza, Ana Maria                                             BRA F        WFM                     1900  0   20 1950  0   20 0     0   0  2001  w   ',
  '2100002        Lima, Pedro                                                  BRA M                                1700  0   20 0     0   0  0     0   0  1999      ',
  '2100003        Lima, Pedro                                                  BRA M                                1600  0   20 0     0   0  0     0   0  1985      ',
];

let dir;
before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rating-list-')); });

function write(name, content, encoding = 'utf8') {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, encoding);
  return file;
}

// ZIP mínimo com um arquivo comprimido (deflate), como o da FIDE.
function zip(name, content) {
  const data = Buffer.from(content, 'latin1');
  const deflated = zlib.deflateRawSync(data);
  const file_name = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(deflated.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(file_name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(deflated.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(file_name.length, 28);
  central.writeUInt32LE(0, 42);
  const cd_offset = local.length + file_name.length + deflated.length;
  const cd_size = central.length + file_name.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(cd_size, 12); end.writeUInt32LE(cd_offset, 16);
  const file = path.join(dir, 'lista.zip');
  fs.writeFileSync(file, Buffer.concat([local, file_name, deflated, central, file_name, end]));
  return file;
}

const players = () => [
  { uuid: 'p1', name: 'Jogador Com ID', fide_id: '1401815', fide_rating: 2400 },
  { uuid: 'p2', name: 'Marcelo Machado Abadi' },
  { uuid: 'p3', name: 'Ana Maria Souza', federation: 'BRA' },
  { uuid: 'p4', name: 'Pedro Lima' },
  { uuid: 'p5', name: 'Fora da Lista' },
];

test('lista da FIDE: por ID, pelo nome (único) e nome repetido na lista', async () => {
  const file = write('players_list_foa.txt', [FIDE_HEADER, ...FIDE_ROWS].join('\r\n') + '\r\n');
  const r = await ratingList.compare(file, players(), { rating_type: 'RAPID' });
  assert.equal(r.kind, 'FIDE');
  const by = Object.fromEntries(r.changes.map((c) => [c.player_uuid, c]));
  assert.equal(by.p1.matched_by, 'ID');
  assert.deepEqual(by.p1.fields.fide_rating, [2400, 2502]);
  assert.deepEqual(by.p1.fields.title, [null, 'GM']);
  assert.equal(by.p2.matched_by, 'NOME');
  assert.deepEqual(by.p2.fields.fide_id, [null, '580001270']);
  assert.deepEqual(by.p2.fields.fide_rating, [null, 1650]);
  assert.deepEqual(by.p3.fields.title, [null, 'WFM'], 'título feminino quando não há título absoluto');
  assert.deepEqual(by.p3.fields.sex, [null, 'F']);
  assert.deepEqual(r.ambiguous.map((a) => a.player_uuid), ['p4'], 'dois "Lima, Pedro" na lista: não escolhe');
  assert.deepEqual(r.not_found.map((n) => n.player_uuid), ['p5']);
});

test('lista da FIDE dentro do ZIP baixado do site', async () => {
  const file = zip('players_list_foa.txt', [FIDE_HEADER, ...FIDE_ROWS].join('\r\n') + '\r\n');
  const r = await ratingList.compare(file, players(), { rating_type: 'STANDARD' });
  assert.equal(r.kind, 'FIDE');
  assert.deepEqual(r.changes.find((c) => c.player_uuid === 'p1').fields.fide_rating, [2400, 2429]);
});

test('lista nacional em CSV do Excel (ANSI, ponto e vírgula, acentos)', async () => {
  const csv = 'ID CBX;Nome;Rating;Rápido;FIDE ID;Fed\r\n'
    + '123;"Souza, Ana Maria";1850;1800;2100001;BRA\r\n'
    + '456;João Ávila;1500;0;;BRA\r\n';
  const file = write('cbx.csv', csv, 'latin1');
  const list = [
    { uuid: 'a', name: 'Ana Maria Souza', nat_id: '123' },
    { uuid: 'b', name: 'Joao Avila' },
  ];
  const r = await ratingList.compare(file, list, { rating_type: 'STANDARD' });
  assert.equal(r.kind, 'NATIONAL');
  const by = Object.fromEntries(r.changes.map((c) => [c.player_uuid, c]));
  assert.deepEqual(by.a.fields.nat_rating, [null, 1850]);
  assert.deepEqual(by.a.fields.fide_id, [null, '2100001']);
  assert.equal(by.b.matched_by, 'NOME');
  assert.deepEqual(by.b.fields.nat_id, [null, '456']);
  const rapid = await ratingList.compare(file, list, { rating_type: 'RAPID' });
  assert.deepEqual(rapid.changes.find((c) => c.player_uuid === 'a').fields.nat_rating, [null, 1800]);
  assert.equal(rapid.changes.find((c) => c.player_uuid === 'b').fields.nat_rating, undefined, 'sem rating rápido: continua vazio');
});

test('CSV sem coluna de nome ou de rating é recusado com mensagem', async () => {
  await assert.rejects(ratingList.compare(write('x.csv', 'a;b\r\n1;2\r\n'), players()), /coluna do nome/);
});

test('prévia e aplicação no torneio', async () => {
  const c = await bootstrap();
  const ratingController = require('../controllers/rating-list.controller');
  const event = await createEvent();
  const T = await createTournament(c, event.uuid, { rounds_number: 3 });
  const cat = await defaultCategory(c, T);
  await c.players.create(null, T, { name: 'Marcelo Machado Abadi', category_uuid: cat });
  await c.players.create(null, T, { name: 'Jacob Aagaard', category_uuid: cat, fide_id: '1401815' });
  const file = write('players_list_foa.txt', [FIDE_HEADER, ...FIDE_ROWS].join('\r\n') + '\r\n');
  const p = await ratingController.preview(null, T, file, 'STANDARD');
  assert.equal(p.ok, 1);
  assert.equal(p.has_rounds, false);
  assert.equal(p.changes.length, 2);
  const only = p.changes.find((x) => x.matched_by === 'ID').player_uuid;
  const r = await ratingController.apply(null, p.token, [only]);
  assert.deepEqual([r.ok, r.updated], [1, 1]);
  const list = (await c.players.listFromTournament(null, T)).players;
  const jacob = list.find((x) => x.name === 'Jacob Aagaard');
  assert.equal(jacob.fide_rating, 2429);
  assert.equal(jacob.title, 'GM');
  assert.equal(list.find((x) => x.name.startsWith('Marcelo')).fide_rating, null, 'não confirmado: não muda');
  assert.equal((await ratingController.apply(null, p.token)).ok, 0, 'prévia usada não vale de novo');
});

test('ID repetido no torneio: os dois vão para os ambíguos', async () => {
  const file = write('players_list_foa.txt', [FIDE_HEADER, ...FIDE_ROWS].join('\r\n') + '\r\n');
  const r = await ratingList.compare(file, [
    { uuid: 'x', name: 'Um', fide_id: '1401815' },
    { uuid: 'y', name: 'Dois', fide_id: '1401815' },
  ]);
  assert.equal(r.changes.length, 0);
  assert.deepEqual(r.ambiguous.map((a) => a.player_uuid).sort(), ['x', 'y']);
  assert.match(r.ambiguous[0].reason, /repetido/);
});

test('a leitura não deixa o arquivo aberto (Windows permite substituir a lista)', async () => {
  // Lista grande o bastante para a leitura parar no meio (como a da FIDE, com 2 milhões de linhas).
  const filler = Array.from({ length: 20000 }, (_, i) => FIDE_ROWS[3].replace('2100002', String(3000000 + i)));
  const file = zip('players_list_foa.txt', [FIDE_HEADER, ...FIDE_ROWS, ...filler].join('\r\n') + '\r\n');
  const opened = [];
  const original = fs.createReadStream;
  fs.createReadStream = (...args) => { const st = original(...args); opened.push(st); return st; };
  try {
    await ratingList.compare(file, players());
  } finally {
    fs.createReadStream = original;
  }
  assert.ok(opened.length >= 2, 'teste do tipo + leitura');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(opened.map((st) => st.destroyed), opened.map(() => true));
});
