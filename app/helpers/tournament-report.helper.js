// Relatório completo do torneio para exportar em Excel (.xlsx) ou página HTML:
// classificação, tabela cruzada, emparceiramentos e resultados de cada rodada,
// premiação e lista de jogadores.
//
// build() monta as seções (tabelas) a partir dos dados do torneio; toXlsx() e
// toHtml() só mudam a apresentação. Funções puras (os dados vêm do
// controller: controllers/standing.controller.js, exportReport).
const crosstableHelper = require('./crosstable.helper');
const tiebreakHelper = require('./tiebreak.helper');
const unplayedRounds = require('./unplayed-rounds.helper');
const nameHelper = require('./name.helper');
const { buildXlsx, xmlEscape } = require('./xlsx-writer.helper');

const HALF = '½';

function pointsText(points) {
  const n = Number(points) || 0;
  const whole = Math.floor(n);
  const half = Math.abs(n - whole - 0.5) < 1e-9;
  if (half) return (whole === 0) ? HALF : String(whole) + HALF;
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

function nameOf(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.name || '';
}

function ratingOrEmpty(value) {
  const n = Number(value);
  return (Number.isFinite(n) && n > 0) ? n : '';
}

// Resultado de uma mesa: "1 - 0", "½ - ½", "+ - -" (W.O.)...
function boardResult(p) {
  if (!p.player_b_uuid) {
    if (!p.have_result) return '';
    const label = (p.bye_type === 'ABSENT') ? 'ausente' : 'bye';
    return label + ' (' + pointsText(p.player_a_result) + ')';
  }
  if (!p.have_result) return '';
  const side = (result, own_wo, other_wo) => own_wo ? '-' : (other_wo ? '+' : crosstableHelper.resultText(result));
  return side(p.player_a_result, p.player_a_wo, p.player_b_wo) + ' - ' + side(p.player_b_result, p.player_b_wo, p.player_a_wo);
}

function standingsSection(tournament, standings, nm) {
  const names = new Map(tiebreakHelper.tiebreaks().map(t => [t.id, t.name]));
  const tiebreak_ids = (standings[0] && standings[0].tiebreaks || []).map(t => t.id);
  const has_categories = (tournament.categories || []).length > 1;
  const columns = ['Pos.', 'Nº', 'Nome', 'Tít.', 'Fed.', 'Rating']
    .concat(has_categories ? ['Categoria', 'Pos. cat.'] : [])
    .concat(['Cidade', 'Clube', 'Pts'])
    .concat(tiebreak_ids.map((_, i) => 'Des' + (i + 1)));
  const rows = standings.map(s => [
    s.place, s.player.start_number, nm(s.player.name), s.player.title || '', s.player.federation || '',
    ratingOrEmpty(crosstableHelper.playerRating(s.player)),
  ].concat(has_categories ? [nameOf(s.category), s.category_place] : [])
    .concat([nameOf(s.player.city), nameOf(s.player.club), Number(s.points)])
    .concat((s.tiebreaks || []).map(t => {
      const n = Number(t.value);
      return (t.value !== '' && Number.isFinite(n)) ? n : t.value;
    })));
  const notes = tiebreak_ids.map((id, i) => 'Des' + (i + 1) + ': ' + (names.get(id) || id));
  return { id: 'classificacao', title: 'Classificação', columns, rows, notes, widths: [6, 5, 34, 5, 5, 7].concat(has_categories ? [14, 8] : []).concat([16, 16, 6]) };
}

function crosstableSection(tournament, standings, pairings, round_count, nm) {
  const table = crosstableHelper.build({ tournament_type: tournament.tournament_type, standings, pairings, round_count });
  const notes = [];
  let columns;
  let rows;
  let widths;
  if (table.type === 'SCHURING') {
    widths = [5, 30, 7];
    columns = ['#', 'Nome', 'Rating'].concat(table.columns.map(String)).concat(['Pts', 'Pos.']);
    rows = table.rows.map(r => [r.rank, nm(r.name), ratingOrEmpty(r.rating)].concat(r.cells.map(c => c.text)).concat([r.points, r.place]));
    notes.push('# = número da linha. Em cada casa, o resultado do jogador da linha contra o da coluna (no turno e returno, os dois resultados).');
  } else {
    widths = [5, 5, 30, 7];
    columns = ['#', 'Nº', 'Nome', 'Rating'].concat(table.columns.map(r => 'R' + r)).concat(['Pts', 'Pos.']);
    rows = table.rows.map(r => [r.rank, r.start_number, nm(r.name), ratingOrEmpty(r.rating)]
      .concat(r.cells.map(c => [c.text + (c.color || ''), c.result || ''].filter(Boolean).join(' ')))
      .concat([r.points, r.place]));
    notes.push('# = número da linha. Em cada rodada: # do adversário, cor (b = Brancas, p = Pretas) e resultado (+ / - = W.O.). "bye" = bye do emparceiramento; "—" = não jogou.');
  }
  return { id: 'tabela-cruzada', title: 'Tabela cruzada', columns, rows, notes, widths };
}

// table_start_number: nº da primeira mesa do torneio (mesmo deslocamento da tela
// de emparceiramentos, PairingDTO.convertToExport).
function roundSections(players, pairings, round_count, table_start_number, nm) {
  const by_uuid = new Map(players.map(p => [p.uuid, p]));
  const by_round = new Map();
  for (const p of pairings) {
    if (!by_round.has(p.round_number)) by_round.set(p.round_number, []);
    by_round.get(p.round_number).push(p);
  }
  // Pontos de cada jogador antes da rodada, pela mesma regra da classificação
  // (unplayedRounds.classify: sem resultado ou derrota por W.O. = 0).
  const totals = new Map();
  const sections = [];
  for (let round = 1; round <= round_count; round++) {
    const boards = (by_round.get(round) || [])
      .sort((a, b) => (!a.player_b_uuid - !b.player_b_uuid) || ((Number(a.number) || 0) - (Number(b.number) || 0)));
    const before = (uuid) => totals.get(uuid) || 0;
    const rows = boards.map(p => {
      const a = by_uuid.get(p.player_a_uuid) || {};
      const b = p.player_b_uuid ? (by_uuid.get(p.player_b_uuid) || {}) : null;
      return [
        p.player_b_uuid ? ((Number(p.number) || 0) + table_start_number - 1 || '') : '',
        a.start_number, nm(a.name), before(p.player_a_uuid),
        boardResult(p),
        b ? b.start_number : '', b ? nm(b.name) : '', b ? before(p.player_b_uuid) : '',
      ];
    });
    for (const p of boards) {
      totals.set(p.player_a_uuid, before(p.player_a_uuid) + unplayedRounds.classify(p, 'a').points);
      if (p.player_b_uuid) totals.set(p.player_b_uuid, before(p.player_b_uuid) + unplayedRounds.classify(p, 'b').points);
    }
    sections.push({
      id: 'rodada-' + round,
      title: 'Rodada ' + round,
      columns: ['Mesa', 'Nº', 'Brancas', 'Pts', 'Resultado', 'Nº', 'Negras', 'Pts'],
      rows,
      notes: ['Pts = pontos antes da rodada.'],
      widths: [6, 5, 30, 5, 10, 5, 30, 5],
    });
  }
  return sections;
}

function prizesSection(prizes, nm) {
  if (!prizes) return null;
  const rows = [];
  const add = (group, entries) => {
    for (const w of entries) {
      rows.push([group, w.prize + 'º', w.place + (w.tied ? ' (empate)' : ''), w.player.start_number, nm(w.player.name), w.points, nameOf(w.category)]);
    }
  };
  add('Geral', prizes.general || []);
  for (const c of prizes.categories || []) add(c.category.name, c.winners);
  if (rows.length === 0) return null;
  const notes = [(prizes.policy === 'ACCUMULATE') ? 'Os prêmios acumulam (geral e categoria).' : 'Cada jogador recebe um prêmio só; o da classificação geral tem prioridade.'];
  if (rows.some(r => String(r[2]).includes('empate'))) notes.push('Empate: mesma pontuação e mesmos desempates; vale o regulamento do torneio.');
  return { id: 'premiacao', title: 'Premiação', columns: ['Premiação', 'Prêmio', 'Pos.', 'Nº', 'Nome', 'Pts', 'Categoria'], rows, notes, widths: [16, 7, 12, 5, 30, 6, 14] };
}

function playersSection(players, nm) {
  const sorted = [...players].sort((a, b) => (Number(a.start_number) || Infinity) - (Number(b.start_number) || Infinity) || String(a.name).localeCompare(String(b.name)));
  return {
    id: 'jogadores',
    title: 'Jogadores',
    columns: ['Nº', 'Nome', 'Tít.', 'Fed.', 'ID FIDE', 'Rating FIDE', 'Rating nacional', 'Nascimento', 'Sexo', 'Categoria', 'Cidade', 'Clube'],
    rows: sorted.map(p => [
      p.start_number, nm(p.name), p.title || '', p.federation || '', p.fide_id || '', ratingOrEmpty(p.fide_rating), ratingOrEmpty(p.nat_rating),
      p.borndate || '', p.sex || '', nameOf(p.category), nameOf(p.city), nameOf(p.club),
    ]),
    notes: [],
    widths: [5, 34, 5, 5, 11, 8, 8, 11, 5, 14, 16, 16],
  };
}

// event: { name, place, date_start, date_finish } (opcional)
// tournament: com categories e tournament_type
// standings: classificação da rodada `round_count`, na ordem
// players: todos os jogadores do torneio (com category, city, club)
// pairings: emparceiramentos até a rodada (round_number, number, player_*...)
// prizes: resultado de helpers/prize.helper.build (opcional)
// last_round: última rodada do torneio (no suíço, o número de rodadas; no
// Schüring, a última gerada): define se é a classificação final.
function build({ event, tournament, standings, players, pairings, round_count, prizes, last_round }) {
  const is_final = Number(round_count) >= Number(last_round);
  // Nomes como "Sobrenome, Nome" se o torneio pede (helpers/name.helper.js).
  const nm = (name) => nameHelper.displayName(name, tournament);
  const sections = [
    standingsSection(tournament, standings, nm),
    crosstableSection(tournament, standings, pairings, round_count, nm),
    prizesSection(prizes, nm),
    ...roundSections(players, pairings, round_count, Number(tournament.table_start_number) || 1, nm),
    playersSection(players, nm),
  ].filter(Boolean);
  const subtitle = is_final ? 'Classificação final' : 'Até a rodada ' + round_count;
  return {
    event_name: (event && event.name) || '',
    tournament_name: tournament.name,
    subtitle,
    sections,
  };
}

// Cada seção vira uma aba: título do torneio, título da seção, linha em branco
// e cabeçalho das colunas (as 4 linhas ficam em negrito e congeladas).
function toXlsx(report) {
  const title = [report.event_name, report.tournament_name].filter(Boolean).join(' - ') + ' (' + report.subtitle + ')';
  return buildXlsx(report.sections.map(section => {
    const rows = [[title], [section.title], [], section.columns]
      .concat(section.rows)
      .concat(section.notes.length > 0 ? [[]].concat(section.notes.map(n => [n])) : []);
    return { name: section.title, rows, header_rows: 4, widths: section.widths };
  }));
}

const CSS = 'body{font-family:Segoe UI,Arial,sans-serif;margin:24px;color:#222}'
  + 'h1{font-size:1.5em;margin:0}h2{font-size:1.2em;margin:4px 0 16px;font-weight:normal}'
  + 'h3{margin-top:32px;border-bottom:2px solid #444;padding-bottom:4px}'
  + 'nav a{margin-right:12px}table{border-collapse:collapse;font-size:.9em}'
  + 'th,td{border:1px solid #bbb;padding:3px 7px;text-align:left;white-space:nowrap}'
  + 'th{background:#eee}tbody tr:nth-child(even){background:#f7f7f7}td.n{text-align:right}'
  + '.notes{font-size:.85em;color:#555}.wrap{overflow-x:auto}'
  + '@media print{nav{display:none}h3{page-break-before:always}h3:first-of-type{page-break-before:auto}}';

function toHtml(report) {
  const esc = (v) => xmlEscape((v === null || v === undefined) ? '' : v);
  const out = ['<!DOCTYPE html>', '<html lang="pt-BR"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' + esc([report.tournament_name, report.event_name].filter(Boolean).join(' - ')) + '</title>',
    '<style>' + CSS + '</style></head><body>'];
  if (report.event_name) out.push('<h1>' + esc(report.event_name) + '</h1>');
  out.push('<h2>' + esc(report.tournament_name) + ' — ' + esc(report.subtitle) + '</h2>');
  out.push('<nav>' + report.sections.map(s => '<a href="#' + s.id + '">' + esc(s.title) + '</a>').join('') + '</nav>');
  for (const s of report.sections) {
    out.push('<h3 id="' + s.id + '">' + esc(s.title) + '</h3><div class="wrap"><table><thead><tr>'
      + s.columns.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>');
    for (const row of s.rows) {
      out.push('<tr>' + row.map(cell => '<td' + ((typeof cell === 'number') ? ' class="n"' : '') + '>' + esc(cell) + '</td>').join('') + '</tr>');
    }
    out.push('</tbody></table></div>');
    if (s.notes.length > 0) out.push('<p class="notes">' + s.notes.map(esc).join('<br>') + '</p>');
  }
  out.push('<p class="notes">Gerado pelo XadrezSuíço Emparceirador.</p></body></html>');
  return out.join('\n');
}

module.exports = { build, toXlsx, toHtml, boardResult, pointsText };
