// Exportação do torneio no formato TRF da FIDE (TRF16, "FIDE Tournament
// Report File"), o arquivo de resultados aceito pela FIDE e exigido pela CBX
// junto do relatório do torneio.
//
// Linha de jogador (colunas a partir de 1):
//   1-3 "001", 5-8 nº inicial, 10 sexo (m/w), 11-13 título, 15-47 nome,
//   49-52 rating FIDE, 54-56 federação, 58-68 ID FIDE, 70-79 nascimento
//   (AAAA/MM/DD), 81-84 pontos, 86-89 posição; cada rodada ocupa 10 colunas a
//   partir da 92: adversário (4), espaço, cor (w/b/-), espaço, resultado.
//
// Resultados: 1 = 0 partida jogada; + - W.O. (com adversário e cor);
// U bye do emparceiramento; F H Z rodada sem jogar valendo 1, ½ ou 0.
//
// No TRF, "+" e "U" valem 1 ponto. Quando o regulamento dá outro valor ao W.O. ou
// ao bye, esses códigos não somariam os pontos da coluna 81 e o arquivo seria
// recusado (ex.: pelo bbpPairings, "score does not match"). Nesses casos a rodada
// vai como rodada sem jogar com os pontos dados: H (½) ou Z (0) para quem venceu
// por W.O. ou recebeu o bye, e Z para quem perdeu por W.O. Para a FIDE, W.O. não
// é partida jogada (não entra no rating), então nada se perde.
//
// O arquivo é texto ASCII: acentos são retirados para as colunas não
// desalinharem em programas que leem o arquivo byte a byte.

// Ritmo do evento (códigos do cadastro) no campo 122.
const nameHelper = require('./name.helper');

const TIME_CONTROLS = { STD: 'Standard', RPD: 'Rapid', BTZ: 'Blitz' };

const TITLE_CODES = { GM: 'GM', IM: 'IM', FM: 'FM', CM: 'CM', WGM: 'WGM', WIM: 'WIM', WFM: 'WFM', WCM: 'WCM' };

function ascii(text) {
  return String(text == null ? '' : text)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Aceita AAAA-MM-DD ou DD/MM/AAAA; devolve AAAA/MM/DD ou ''.
function trfDate(value) {
  const text = String(value || '').trim();
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  m = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return '';
}

function pointsText(points) {
  return Number(points).toFixed(1).padStart(4);
}

function put(line, column, text) {
  return line.padEnd(column - 1) + text;
}

function resultCode(points) {
  const p = Number(points);
  if (p === 1) return '1';
  if (p === 0.5) return '=';
  if (p === 0) return '0';
  throw new Error('resultado não suportado no TRF: ' + points);
}

function unplayedCode(points) {
  const p = Number(points);
  if (p >= 1) return 'F';
  if (p >= 0.5) return 'H';
  return 'Z';
}

// Célula da rodada para um jogador. pairing: item de listForTiebreaks.
function cell(pairing, place, number_by_uuid, bye_points) {
  if (!pairing) return '0000 - Z';
  if (!pairing.have_result) {
    throw new Error(`a rodada ${pairing.round_number} tem partidas sem resultado`);
  }
  const own_points = Number((place === 'a') ? pairing.player_a_result : pairing.player_b_result) || 0;
  if (pairing.is_bye || !pairing.player_b_uuid) {
    // "U" vale 1 ponto no TRF: bye de ½ ou 0 (regulamento) vai como H ou Z.
    if (pairing.bye_type === 'PAB' && own_points === 1) return '0000 - U';
    // Dados antigos sem bye_type: bye de 1 ponto = bye do emparceiramento.
    if (!pairing.bye_type && own_points >= 1) return '0000 - U';
    return '0000 - ' + unplayedCode(own_points);
  }
  const own_wo = (place === 'a') ? pairing.player_a_wo : pairing.player_b_wo;
  const opp_wo = (place === 'a') ? pairing.player_b_wo : pairing.player_a_wo;
  const opponent_uuid = (place === 'a') ? pairing.player_b_uuid : pairing.player_a_uuid;
  const opponent = number_by_uuid.get(opponent_uuid);
  if (!opponent) throw new Error('adversário fora do torneio');
  const color = (place === 'a') ? 'w' : 'b';
  // W.O. de um lado só cuja vitória não vale 1 ponto (regulamento): "+" não
  // representaria os pontos, então os dois ficam como rodada sem jogar.
  if (Boolean(own_wo) !== Boolean(opp_wo)) {
    const winner_points = Number(own_wo ? ((place === 'a') ? pairing.player_b_result : pairing.player_a_result) : own_points) || 0;
    if (winner_points !== 1) return '0000 - ' + unplayedCode(own_points);
  }
  let result;
  // Os campos de W.O. dizem quem venceu (W.O. de 1 ponto: "+" e "-").
  if (own_wo) result = '-';
  else if (opp_wo) result = '+';
  else result = resultCode(own_points);
  return String(opponent).padStart(4) + ' ' + color + ' ' + result;
}

// tournament: { name, tournament_type, rounds_number, bye_points, event: { name, place, date_start, date_finish, time_control } }
// standings: classificação da rodada (place, points, player com start_number e dados FIDE)
// pairings: listForTiebreaks até a rodada
// options: { federation, chief_arbiter, deputy_arbiter, city }
function build({ tournament, standings, pairings, round_count, options = {} }) {
  const event = tournament.event || {};
  // Posição única (colunas 86-89), na ordem da classificação: empatados em tudo
  // dividem a colocação no sistema, mas no TRF cada jogador tem a sua.
  const rank_of = new Map(standings.map((s, i) => [s.player.uuid, i + 1]));
  const rows = [...standings].sort((a, b) => Number(a.player.start_number) - Number(b.player.start_number));
  const number_by_uuid = new Map(rows.map((s) => [s.player.uuid, Number(s.player.start_number)]));
  for (const [uuid, n] of number_by_uuid) {
    if (!Number.isInteger(n) || n < 1) throw new Error('há jogador sem número inicial: ' + uuid);
  }

  const by_round = new Map();
  for (const p of pairings) {
    if (p.round_number > round_count) continue;
    for (const place of ['a', 'b']) {
      const uuid = (place === 'a') ? p.player_a_uuid : p.player_b_uuid;
      if (uuid) by_round.set(uuid + ':' + p.round_number, { pairing: p, place });
    }
  }

  const rated = rows.filter((s) => Number(s.player.fide_rating) > 0).length;
  const type = (tournament.tournament_type === 'SCHURING') ? 'Round robin' : 'Swiss system';
  const header = [
    ['012', ascii([event.name, tournament.name].filter(Boolean).join(' - ')).slice(0, 80) || 'Torneio'],
    ['022', ascii(options.city || event.place)],
    ['032', ascii(options.federation).toUpperCase()],
    ['042', trfDate(event.date_start)],
    ['052', trfDate(event.date_finish)],
    ['062', String(rows.length)],
    ['072', String(rated)],
    ['082', '0'],
    ['092', type],
    ['102', ascii(options.chief_arbiter)],
    ['112', ascii(options.deputy_arbiter)],
    ['122', TIME_CONTROLS[event.time_control] || ascii(event.time_control)],
  ];
  const lines = header.filter(([, value]) => value !== '').map(([code, value]) => code + ' ' + value);

  for (const s of rows) {
    const p = s.player;
    let line = '001 ' + String(p.start_number).padStart(4);
    const sex = (p.sex === 'F') ? 'w' : (p.sex === 'M' ? 'm' : ' ');
    line = put(line, 10, sex + (TITLE_CODES[p.title] || '').padStart(3));
    // A FIDE pede "Sobrenome, Nome" (helpers/name.helper.js).
    line = put(line, 15, ascii(nameHelper.surnameFirst(p.name)).padEnd(33).slice(0, 33));
    if (Number(p.fide_rating) > 0) line = put(line, 49, String(p.fide_rating).padStart(4));
    if (p.federation) line = put(line, 54, ascii(p.federation).toUpperCase().slice(0, 3));
    if (Number(p.fide_id) > 0) line = put(line, 58, String(Number(p.fide_id)).padStart(11));
    const born = trfDate(p.borndate);
    if (born) line = put(line, 70, born);
    line = put(line, 81, pointsText(s.points));
    line = put(line, 86, String(rank_of.get(p.uuid)).padStart(4));
    for (let round = 1; round <= round_count; round++) {
      const found = by_round.get(p.uuid + ':' + round);
      line = put(line, 92 + 10 * (round - 1), found ? cell(found.pairing, found.place, number_by_uuid, tournament.bye_points) : '0000 - Z');
    }
    lines.push(line.trimEnd());
  }
  return lines.join('\r\n') + '\r\n';
}

module.exports = { build, trfDate, ascii, cell };
