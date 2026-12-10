const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { bootstrap, createEvent, createTournament, defaultCategory, model } = require('./helpers/setup');
const xlsx = require('../helpers/xlsx-writer.helper');
const tournamentReport = require('../helpers/tournament-report.helper');

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

// Lê o zip gerado (cabeçalhos locais), conferindo o CRC de cada arquivo.
function unzip(buffer) {
  const files = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const crc = buffer.readUInt32LE(offset + 14);
    const compressed_size = buffer.readUInt32LE(offset + 18);
    const size = buffer.readUInt32LE(offset + 22);
    const name_length = buffer.readUInt16LE(offset + 26);
    const extra_length = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString('utf8', offset + 30, offset + 30 + name_length);
    const start = offset + 30 + name_length + extra_length;
    const raw = buffer.subarray(start, start + compressed_size);
    const data = (method === 8) ? zlib.inflateRawSync(raw) : raw;
    assert.equal(data.length, size, name);
    assert.equal(xlsx.crc32(data), crc, name + ': CRC');
    files.set(name, data.toString('utf8'));
    offset = start + compressed_size;
  }
  // Diretório central e fim do zip.
  assert.equal(buffer.readUInt32LE(offset), 0x02014b50);
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50);
  assert.equal(buffer.readUInt16LE(end + 10), files.size);
  assert.equal(buffer.readUInt32LE(end + 16), offset, 'início do diretório central');
  return files;
}

test('xlsx: nomes de colunas e de abas', () => {
  assert.deepEqual([0, 25, 26, 27, 51, 52, 701, 702].map(xlsx.columnName), ['A', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
  assert.deepEqual(xlsx.sheetNames(['Rodada 1', 'rodada 1', 'A/B:C?', 'x'.repeat(40), '']),
    ['Rodada 1', 'rodada 1 2', 'A B C', 'x'.repeat(31), 'Planilha 5']);
  assert.equal(xlsx.crc32(Buffer.from('123456789')), 0xCBF43926);
});

test('xlsx: zip válido com as partes do Office Open XML, textos, números e negrito', () => {
  const buffer = xlsx.buildXlsx([
    { name: 'Classificação', header_rows: 1, widths: [6, 30], rows: [['Pos.', 'Nome'], [1, 'José <Zé> & Cia'], [2.5, null], [{ value: 'Total', bold: true }]] },
    { name: 'Outra', rows: [['x']] },
  ]);
  const files = unzip(buffer);
  assert.deepEqual([...files.keys()], ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
    'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
  assert.match(files.get('xl/workbook.xml'), /<sheet name="Classificação" sheetId="1" r:id="rId1"\/><sheet name="Outra" sheetId="2" r:id="rId2"\/>/);
  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Pos\.<\/t><\/is><\/c>/);
  assert.match(sheet, /<c r="A2"><v>1<\/v><\/c><c r="B2" t="inlineStr"><is><t xml:space="preserve">José &lt;Zé&gt; &amp; Cia<\/t><\/is><\/c>/);
  assert.match(sheet, /<row r="3"><c r="A3"><v>2.5<\/v><\/c><\/row>/);
  assert.match(sheet, /<c r="A4" s="1" t="inlineStr">/);
  assert.match(sheet, /<pane ySplit="1" topLeftCell="A2"/);
  assert.match(sheet, /<col min="2" max="2" width="30" customWidth="1"\/>/);
  // Arquivo igual para o mesmo conteúdo (data fixa).
  assert.deepEqual(xlsx.buildXlsx([{ name: 'a', rows: [[1]] }]), xlsx.buildXlsx([{ name: 'a', rows: [[1]] }]));
});

test('relatório: notação dos resultados', () => {
  const board = (extra) => ({ player_a_uuid: 'a', player_b_uuid: 'b', have_result: true, player_a_result: 1, player_b_result: 0, ...extra });
  assert.equal(tournamentReport.boardResult(board()), '1 - 0');
  assert.equal(tournamentReport.boardResult(board({ player_a_result: 0.5, player_b_result: 0.5 })), '½ - ½');
  assert.equal(tournamentReport.boardResult(board({ player_a_result: 0, player_b_result: 1 })), '0 - 1');
  assert.equal(tournamentReport.boardResult(board({ player_b_wo: true })), '+ - -');
  assert.equal(tournamentReport.boardResult(board({ player_a_wo: true, player_b_wo: true, player_a_result: 0 })), '- - -');
  assert.equal(tournamentReport.boardResult(board({ have_result: false })), '');
  assert.equal(tournamentReport.boardResult({ player_a_uuid: 'a', player_b_uuid: null, have_result: true, player_a_result: 1, bye_type: 'PAB' }), 'bye (1)');
  assert.equal(tournamentReport.boardResult({ player_a_uuid: 'a', player_b_uuid: null, have_result: true, player_a_result: 0.5, bye_type: 'ABSENT' }), 'ausente (½)');
  assert.deepEqual([0, 0.5, 1, 2.5, 3].map(tournamentReport.pointsText), ['0', '½', '1', '2½', '3']);
});

async function playedTournament() {
  const T = await createTournament(c, event.uuid, { name: 'Aberto <Teste>', rounds_number: 2, tiebreaks: ['XZT_002', 'XZT_006'], general_prizes: 1 });
  const category_uuid = await defaultCategory(c, T);
  for (const [name, rating] of [['Ana', 2000], ['Bruno', 1900], ['Carla', 1800], ['Davi', 1700], ['Eva', 1600]]) {
    const r = await c.players.create(null, T, { name, category_uuid, fide_rating: rating, federation: 'BRA' });
    assert.equal(r.ok, 1, r.message);
  }
  const t = (await c.tournaments.get(null, T)).tournament;
  assert.equal((await c.tournaments.update(null, T, { ...t, ordering_sequence: ['FIDE_RATING'] })).ok, 1);
  for (let round = 1; round <= 2; round++) {
    const g = await c.rounds.generateRound(null, T);
    assert.equal(g.ok, 1, g.message);
    const list = await c.pairings.listFromRound(null, g.data.uuid);
    for (const p of list.pairings) {
      if (!p.player_b_uuid) continue;
      const r = await c.pairings.update(null, { ...p, player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: false, have_result: true }, true);
      assert.equal(r.ok, 1);
    }
  }
  const last = await c.rounds.getLastRound(null, T);
  assert.equal((await c.rounds.updateStandings(null, last.round.uuid)).ok, 1);
  return T;
}

test('relatório do torneio: seções, classificação, rodadas com pontos antes da rodada', async () => {
  const T = await playedTournament();
  const r = await c.standings.report(null, T, 2);
  assert.equal(r.ok, 1, r.message);
  const report = r.report;
  assert.equal(report.tournament_name, 'Aberto <Teste>');
  assert.equal(report.subtitle, 'Classificação final');
  assert.deepEqual(report.sections.map(s => s.title), ['Classificação', 'Tabela cruzada', 'Premiação', 'Rodada 1', 'Rodada 2', 'Jogadores']);

  const standings = report.sections[0];
  assert.deepEqual(standings.columns, ['Pos.', 'Nº', 'Nome', 'Tít.', 'Fed.', 'Rating', 'Cidade', 'Clube', 'Pts', 'Des1', 'Des2']);
  assert.equal(standings.rows.length, 5);
  assert.deepEqual(standings.notes, ['Des1: Buchholz Totais', 'Des2: Sonneborn-Berger']);
  const total = standings.rows.reduce((sum, row) => sum + row[8], 0);
  assert.equal(total, 2 * 2 + 2, '2 partidas e 1 bye por rodada');

  const round1 = report.sections[3];
  assert.deepEqual(round1.columns, ['Mesa', 'Nº', 'Brancas', 'Pts', 'Resultado', 'Nº', 'Negras', 'Pts']);
  // Na 1ª rodada (pelo rating): 1 × 3 e 4 × 2 (cores alternadas); o 5 fica com o bye.
  assert.deepEqual(round1.rows, [
    [1, 1, 'Ana', 0, '1 - 0', 3, 'Carla', 0],
    [2, 4, 'Davi', 0, '1 - 0', 2, 'Bruno', 0],
    ['', 5, 'Eva', 0, 'bye (1)', '', '', ''],
  ]);
  const round2 = report.sections[4];
  for (const row of round2.rows) {
    if (row[2] === 'Ana' || row[6] === 'Ana') assert.equal(row[row[2] === 'Ana' ? 3 : 7], 1, 'Ana tinha 1 ponto antes da rodada 2');
  }

  const players = report.sections[5];
  assert.deepEqual(players.rows.map(row => row[1]), ['Ana', 'Bruno', 'Carla', 'Davi', 'Eva']);
  assert.equal(players.rows[0][5], 2000);

  assert.equal(report.sections[2].rows.length, 1, '1 prêmio na geral');
});

test('relatório do torneio: HTML com escape e planilha com uma aba por seção', async () => {
  const T = await playedTournament();
  const report = (await c.standings.report(null, T, 2)).report;

  const html = tournamentReport.toHtml(report);
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.ok(html.includes('Aberto &lt;Teste&gt;'));
  assert.ok(!html.includes('<Teste>'));
  assert.equal((html.match(/<table>/g) || []).length, report.sections.length);
  assert.ok(html.includes('<a href="#rodada-2">Rodada 2</a>'));

  const files = unzip(tournamentReport.toXlsx(report));
  assert.equal([...files.keys()].filter(k => k.startsWith('xl/worksheets/')).length, report.sections.length);
  assert.match(files.get('xl/workbook.xml'), /name="Tabela cruzada"/);
  assert.match(files.get('xl/worksheets/sheet1.xml'), /Evento de teste - Aberto &lt;Teste&gt; \(Classificação final\)/);
});

test('relatório: todos-contra-todos no meio do torneio não sai como classificação final', async () => {
  const T = await createTournament(c, event.uuid, { tournament_type: 'SCHURING', tiebreaks: ['XZT_006'] });
  const category_uuid = await defaultCategory(c, T);
  for (const name of ['Ana', 'Bruno', 'Carla', 'Davi']) assert.equal((await c.players.create(null, T, { name, category_uuid })).ok, 1);
  assert.equal((await c.rounds.generateRound(null, T)).ok, 1);
  const r1 = await c.standings.report(null, T, 1);
  assert.equal(r1.ok, 1, r1.message);
  assert.equal(r1.report.subtitle, 'Até a rodada 1');
  assert.equal((await c.standings.report(null, T, 3)).report.subtitle, 'Classificação final');
  const cross = r1.report.sections.find(s => s.title === 'Tabela cruzada');
  assert.deepEqual(cross.columns.slice(0, 3), ['#', 'Nome', 'Rating']);
  assert.deepEqual(cross.widths, [5, 30, 7]);
});

test('relatório: rodada intermediária e rodada inexistente', async () => {
  const T = await playedTournament();
  const r1 = await c.standings.report(null, T, 1);
  assert.equal(r1.ok, 1);
  assert.equal(r1.report.subtitle, 'Até a rodada 1');
  assert.deepEqual(r1.report.sections.filter(s => s.title.startsWith('Rodada')).map(s => s.title), ['Rodada 1']);
  assert.equal((await c.standings.report(null, T, 9)).ok, 0);
});

test('relatório: a coluna Mesa usa o nº inicial das mesas do torneio, como a tela de emparceiramentos', async () => {
  const T = await playedTournament();
  await model('tournament.model').update({ table_start_number: 11 }, { where: { uuid: T } });
  const round = await c.rounds.getByNumber(null, T, 1);
  const screen = (await c.pairings.listFromRound(null, round.round.uuid)).pairings
    .filter(p => p.player_b_uuid).map(p => p.number).sort((a, b) => a - b);
  assert.deepEqual(screen, [11, 12]);
  const r = await c.standings.report(null, T, 2);
  assert.equal(r.ok, 1, r.message);
  const boards = r.report.sections.find(s => s.title === 'Rodada 1').rows.map(row => row[0]);
  assert.deepEqual(boards, [11, 12, '']);
});

test('relatório: com a opção do torneio, nomes como "Sobrenome, Nome" em todas as seções', async () => {
  const T = await playedTournament();
  await model('tournament.model').update({ names_surname_first: true }, { where: { uuid: T } });
  await model('player.model').update({ name: 'Ana Souza Lima' }, { where: { tournamentUuid: T, name: 'Ana' } });
  const r = await c.standings.report(null, T, 2);
  assert.equal(r.ok, 1, r.message);
  for (const title of ['Classificação', 'Tabela cruzada', 'Rodada 1', 'Jogadores']) {
    const cells = r.report.sections.find(s => s.title === title).rows.flat();
    assert.ok(cells.includes('Lima, Ana Souza'), title);
    assert.ok(!cells.includes('Ana Souza Lima'), title);
  }
});
