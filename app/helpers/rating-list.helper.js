// Leitura de listas de rating para atualizar os jogadores do torneio.
//
// - Lista da FIDE: players_list_foa.txt (ou o .zip baixado em
//   ratings.fide.com/download). Texto de colunas fixas; as colunas são lidas
//   pela posição dos títulos do cabeçalho (ID Number, Name, Fed, Sex, Tit,
//   WTit, SRtng, RRtng, BRtng, B-day), então versões antigas da lista, com
//   outras colunas, também funcionam.
// - Lista nacional (CBX ou federação estadual): planilha salva como CSV
//   (separador ; , ou tabulação; UTF-8 ou ANSI). As colunas são reconhecidas
//   pelo nome no cabeçalho (ver CSV_COLUMNS).
//
// O jogador é encontrado pelo ID (FIDE ou nacional) e, se não tiver ID, pelo
// nome (mesmas palavras, em qualquer ordem, sem acentos) quando só um jogador
// da lista tem aquele nome (e a mesma federação, se informada). Achados pelo
// nome são marcados para o árbitro conferir.
const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');
const { Readable } = require('stream');

const TITLES = ['GM', 'IM', 'FM', 'CM', 'WGM', 'WIM', 'WFM', 'WCM'];
const RATING_TYPES = ['STANDARD', 'RAPID', 'BLITZ'];

function nameKey(name) {
  const words = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  return words.sort().join(' ');
}

function title(value) {
  const v = String(value || '').trim().toUpperCase();
  return TITLES.includes(v) ? v : null;
}

function rating(value) {
  const n = parseInt(String(value || '').trim(), 10);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/* ---------- ZIP (só o necessário para o arquivo da FIDE) ---------- */

async function readAt(handle, position, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

// Primeiro arquivo .txt ou .csv dentro do ZIP: { name, stream() }.
async function zipEntry(file_path) {
  const handle = await fs.promises.open(file_path, 'r');
  try {
    const size = (await handle.stat()).size;
    const tail_length = Math.min(size, 65557);
    const tail = await readAt(handle, size - tail_length, tail_length);
    const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) throw new Error('arquivo ZIP inválido');
    const entries = tail.readUInt16LE(eocd + 10);
    const cd_size = tail.readUInt32LE(eocd + 12);
    const cd_offset = tail.readUInt32LE(eocd + 16);
    const cd = await readAt(handle, cd_offset, cd_size);
    let p = 0;
    for (let i = 0; i < entries; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('arquivo ZIP inválido');
      const method = cd.readUInt16LE(p + 10);
      const compressed = cd.readUInt32LE(p + 20);
      const name_length = cd.readUInt16LE(p + 28);
      const extra_length = cd.readUInt16LE(p + 30);
      const comment_length = cd.readUInt16LE(p + 32);
      const local_offset = cd.readUInt32LE(p + 42);
      const name = cd.toString('utf8', p + 46, p + 46 + name_length);
      p += 46 + name_length + extra_length + comment_length;
      if (!/\.(txt|csv)$/i.test(name)) continue;
      if (method !== 0 && method !== 8) throw new Error('compressão do ZIP não suportada');
      const local = await readAt(handle, local_offset, 30);
      const start = local_offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      return {
        name,
        stream: () => {
          const raw = fs.createReadStream(file_path, { start, end: start + compressed - 1 });
          if (method !== 8) return raw;
          const inflate = raw.pipe(zlib.createInflateRaw());
          inflate.source = raw;
          return inflate;
        },
      };
    }
    throw new Error('o ZIP não tem arquivo .txt ou .csv');
  } finally {
    await handle.close();
  }
}

// Fecha o stream e, no ZIP, também o arquivo por trás do descompactador.
function destroyAll(stream) {
  if (stream && stream.source) stream.source.destroy();
  if (stream) stream.destroy();
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

// UTF-8 se for válido; senão Windows-1252/Latin-1 (CSV salvo pelo Excel).
function decode(buffer) {
  const text = buffer.toString('utf8');
  if (!text.includes('\uFFFD')) return text.replace(/^\uFEFF/, '');
  return buffer.toString('latin1');
}

/* ---------- Lista da FIDE ---------- */

const FIDE_COLUMNS = {
  id: 'ID Number', name: 'Name', fed: 'Fed', sex: 'Sex', tit: 'Tit', wtit: 'WTit',
  STANDARD: 'SRtng', RAPID: 'RRtng', BLITZ: 'BRtng', bday: 'B-day',
};

function fideLayout(header) {
  const starts = [];
  const re = /\S+(?: \S+)?/g; // "ID Number" é um título com espaço.
  let m;
  while ((m = re.exec(header))) {
    // Títulos separados por um espaço só ("Fed Sex") viraram um par: separa.
    const text = m[0];
    if (text === 'ID Number') { starts.push({ text, at: m.index }); continue; }
    const parts = text.split(' ');
    starts.push({ text: parts[0], at: m.index });
    if (parts[1]) starts.push({ text: parts[1], at: m.index + parts[0].length + 1 });
  }
  const layout = {};
  for (const [key, label] of Object.entries(FIDE_COLUMNS)) {
    const i = starts.findIndex((s) => s.text === label);
    if (i >= 0) layout[key] = [starts[i].at, (i + 1 < starts.length) ? starts[i + 1].at : undefined];
  }
  if (!layout.id || !layout.name) return null;
  return layout;
}

function fideRow(line, layout) {
  const get = (key) => (layout[key] ? line.slice(layout[key][0], layout[key][1]).trim() : '');
  return {
    fide_id: get('id'),
    name: get('name'),
    federation: get('fed') || null,
    sex: ['M', 'F'].includes(get('sex')) ? get('sex') : null,
    title: title(get('tit')) || title(get('wtit')),
    ratings: { STANDARD: rating(get('STANDARD')), RAPID: rating(get('RAPID')), BLITZ: rating(get('BLITZ')) },
    birth_year: /^\d{4}$/.test(get('bday')) ? get('bday') : null,
  };
}

/* ---------- Lista nacional em CSV ---------- */

const CSV_COLUMNS = {
  nat_id: ['id', 'id_no', 'id no', 'id cbx', 'cbx', 'cbx id', 'id_cbx', 'codigo', 'cod', 'id nacional', 'nat_id', 'id_nat', 'registro'],
  fide_id: ['fide id', 'fide_id', 'fide_no', 'fide no', 'id fide', 'id_fide', 'fideid', 'fide'],
  name: ['name', 'nome', 'jogador', 'nome do jogador'],
  STANDARD: ['rating', 'rtg', 'rtg_nat', 'rtg nat', 'rating nacional', 'rating cbx', 'elo', 'classico', 'standard', 'std', 'rating classico'],
  RAPID: ['rapido', 'rapid', 'rtg_rapid', 'rating rapido'],
  BLITZ: ['blitz', 'rtg_blitz', 'rating blitz'],
  federation: ['fed', 'federacao', 'federation', 'pais'],
  sex: ['sex', 'sexo'],
  title: ['tit', 'title', 'titulo'],
};

function plain(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

function splitCsv(line, sep) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new Error('arquivo vazio');
  const header_line = lines[0];
  const sep = [';', '\t', ','].sort((a, b) => header_line.split(b).length - header_line.split(a).length)[0];
  const header = splitCsv(header_line, sep).map(plain);
  const index = {};
  for (const [key, aliases] of Object.entries(CSV_COLUMNS)) {
    const i = header.findIndex((h) => aliases.includes(h));
    if (i >= 0) index[key] = i;
  }
  if (index.name === undefined) throw new Error('não achei a coluna do nome (Nome / Name) no cabeçalho');
  if (index.STANDARD === undefined && index.RAPID === undefined && index.BLITZ === undefined) {
    throw new Error('não achei a coluna do rating (Rating / Rtg / Rtg_Nat) no cabeçalho');
  }
  return lines.slice(1).map((line) => {
    const v = splitCsv(line, sep);
    const get = (key) => (index[key] !== undefined ? (v[index[key]] || '') : '');
    const sex = get('sex').toUpperCase().charAt(0);
    return {
      nat_id: get('nat_id') || null,
      fide_id: (get('fide_id') || '').replace(/\D/g, '') || null,
      name: get('name'),
      federation: /^[A-Za-z]{3}$/.test(get('federation')) ? get('federation').toUpperCase() : null,
      sex: (sex === 'M' || sex === 'F') ? sex : null,
      title: title(get('title')),
      ratings: { STANDARD: rating(get('STANDARD')), RAPID: rating(get('RAPID')), BLITZ: rating(get('BLITZ')) },
      has_rating: { STANDARD: index.STANDARD !== undefined, RAPID: index.RAPID !== undefined, BLITZ: index.BLITZ !== undefined },
    };
  }).filter((row) => row.name);
}

/* ---------- Leitura e comparação ---------- */

// Abre o arquivo (TXT, CSV ou ZIP) e devolve { kind: 'FIDE'|'NATIONAL', rows: iterador assíncrono }.
async function open(file_path) {
  let stream;
  let name = file_path;
  if (/\.zip$/i.test(file_path)) {
    const entry = await zipEntry(file_path);
    stream = entry.stream;
    name = entry.name;
  } else {
    stream = () => fs.createReadStream(file_path);
  }
  // O início do arquivo diz o tipo: a lista da FIDE começa com "ID Number".
  // A leitura é interrompida na 1ª linha: o arquivo precisa ser fechado à mão
  // (senão fica aberto e o Windows não deixa substituí-lo).
  let first = '';
  const probe = stream();
  const rl_probe = readline.createInterface({ input: probe, crlfDelay: Infinity });
  try {
    for await (const line of rl_probe) { first = line; break; }
  } finally {
    rl_probe.close();
    destroyAll(probe);
  }

  if (/^ID Number\s+Name/.test(first)) {
    const layout = fideLayout(first);
    if (!layout) throw new Error('cabeçalho da lista da FIDE não reconhecido');
    return {
      kind: 'FIDE',
      rows: (async function* () {
        const rl = readline.createInterface({ input: stream(), crlfDelay: Infinity });
        let header = true;
        for await (const line of rl) {
          if (header) { header = false; continue; }
          if (line.trim()) yield fideRow(line, layout);
        }
      })(),
    };
  }
  if (!/\.(csv|txt)$/i.test(name)) throw new Error('formato não reconhecido: use a lista da FIDE (.txt ou .zip) ou uma planilha salva como CSV');
  const rows = parseCsv(decode(await streamToBuffer(stream())));
  return { kind: 'NATIONAL', rows: (async function* () { yield* rows; })() };
}

// players: jogadores do torneio ({ uuid, name, fide_id, nat_id, fide_rating, nat_rating, title, federation, sex }).
// Devolve { kind, changes: [{ player_uuid, name, matched_by, list_name, fields: { campo: [antes, depois] } }], not_found, ambiguous }.
async function compare(file_path, players, { rating_type = 'STANDARD' } = {}) {
  if (!RATING_TYPES.includes(rating_type)) rating_type = 'STANDARD';
  const list = await open(file_path);
  const fide = list.kind === 'FIDE';
  const id_field = fide ? 'fide_id' : 'nat_id';

  const by_id = new Map();
  const by_fide_id = new Map();
  const by_name = new Map();
  // ID repetido no torneio (cadastro duplicado ou erro de digitação): não
  // escolhe um dos dois; os dois vão para "ambíguos".
  const duplicated = new Map(); // player_uuid -> id repetido
  const register = (map, id, p) => {
    if (map.has(id)) {
      duplicated.set(map.get(id).uuid, id);
      duplicated.set(p.uuid, id);
    } else {
      map.set(id, p);
    }
  };
  for (const p of players) {
    const id = String(p[id_field] || '').trim();
    if (id) register(by_id, id, p);
    if (!fide && p.fide_id) register(by_fide_id, String(p.fide_id).trim(), p);
    if (!id) {
      const key = nameKey(p.name);
      if (key) {
        if (!by_name.has(key)) by_name.set(key, []);
        by_name.get(key).push(p);
      }
    }
  }

  const found = new Map(); // player_uuid -> { row, matched_by }
  const name_hits = new Map(); // player_uuid -> [rows]
  for await (const row of list.rows) {
    const id = String(row[id_field] || '').trim();
    if (id && by_id.has(id)) { found.set(by_id.get(id).uuid, { row, matched_by: 'ID' }); continue; }
    if (!fide && row.fide_id && by_fide_id.has(row.fide_id)) {
      const p = by_fide_id.get(row.fide_id);
      if (!found.has(p.uuid)) found.set(p.uuid, { row, matched_by: 'ID FIDE' });
      continue;
    }
    if (by_name.size === 0) continue;
    const candidates = by_name.get(nameKey(row.name));
    if (!candidates) continue;
    for (const p of candidates) {
      if (p.federation && row.federation && p.federation !== row.federation) continue;
      if (!name_hits.has(p.uuid)) name_hits.set(p.uuid, []);
      name_hits.get(p.uuid).push(row);
    }
  }

  const ambiguous = [];
  for (const [uuid, id] of duplicated) {
    found.delete(uuid);
    name_hits.delete(uuid);
    const p = players.find((x) => x.uuid === uuid);
    ambiguous.push({ player_uuid: uuid, name: p.name, reason: 'ID ' + id + ' repetido no torneio' });
  }
  for (const [uuid, rows] of name_hits) {
    if (found.has(uuid)) continue;
    const p = players.find((x) => x.uuid === uuid);
    // Dois jogadores do torneio com o mesmo nome também é ambíguo.
    if (rows.length === 1 && by_name.get(nameKey(p.name)).length === 1) found.set(uuid, { row: rows[0], matched_by: 'NOME' });
    else ambiguous.push({ player_uuid: uuid, name: p.name, options: rows.length, reason: 'mais de um jogador com esse nome' });
  }

  const changes = [];
  for (const p of players) {
    const hit = found.get(p.uuid);
    if (!hit) continue;
    const { row } = hit;
    const next = {};
    if (fide) {
      next.fide_rating = row.ratings[rating_type] || null;
      if (hit.matched_by === 'NOME') next.fide_id = row.fide_id;
      if (row.title) next.title = row.title;
      if (row.federation) next.federation = row.federation;
      if (row.sex) next.sex = row.sex;
    } else {
      const column = row.has_rating[rating_type] ? rating_type : (row.has_rating.STANDARD ? 'STANDARD' : Object.keys(row.has_rating).find((k) => row.has_rating[k]));
      next.nat_rating = row.ratings[column] || null;
      if (row.nat_id && hit.matched_by !== 'ID') next.nat_id = row.nat_id;
      if (row.fide_id && !p.fide_id) next.fide_id = row.fide_id;
      if (row.title && !p.title) next.title = row.title;
      if (row.federation && !p.federation) next.federation = row.federation;
      if (row.sex && !p.sex) next.sex = row.sex;
    }
    const fields = {};
    for (const [key, value] of Object.entries(next)) {
      const before = (p[key] === undefined || p[key] === '' || p[key] === 0) ? null : p[key];
      const after = (value === '' || value === 0) ? null : value;
      if (String(before ?? '') !== String(after ?? '')) fields[key] = [before, after];
    }
    changes.push({ player_uuid: p.uuid, name: p.name, matched_by: hit.matched_by, list_name: row.name, fields });
  }
  const matched = new Set([...found.keys()]);
  const ambiguous_set = new Set(ambiguous.map((a) => a.player_uuid));
  const not_found = players.filter((p) => !matched.has(p.uuid) && !ambiguous_set.has(p.uuid)).map((p) => ({ player_uuid: p.uuid, name: p.name }));
  return { kind: list.kind, rating_type, changes, not_found, ambiguous };
}

module.exports = { compare, nameKey, parseCsv, fideLayout, fideRow, zipEntry, decode, RATING_TYPES };
