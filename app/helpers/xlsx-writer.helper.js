// Gera uma planilha .xlsx (Office Open XML) sem dependências externas: um zip
// com os XML mínimos que o Excel, o LibreOffice e o Google Planilhas aceitam.
//
// sheets: [{ name, rows: [[célula, ...], ...], header_rows, widths }]
//   célula: texto, número, null/undefined (vazia) ou { value, bold }.
//   header_rows: quantas linhas do topo ficam em negrito e congeladas.
//   widths: largura de cada coluna (em caracteres), opcional.
const zlib = require('zlib');

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // Caracteres de controle não são permitidos em XML.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

// Nome da coluna: 0 -> A, 25 -> Z, 26 -> AA.
function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

// Nome de aba: até 31 caracteres, sem : \ / ? * [ ] e sem repetir.
function sheetNames(names) {
  const used = new Set();
  return names.map((raw, i) => {
    const base = String(raw || '').replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Planilha ' + (i + 1);
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = base.slice(0, 31 - String(k).length - 1) + ' ' + k;
    used.add(name.toLowerCase());
    return name;
  });
}

// Estilos: 0 = normal, 1 = negrito.
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
  + '</styleSheet>';

function cellXml(cell, ref, header) {
  const value = (cell !== null && typeof cell === 'object') ? cell.value : cell;
  const bold = header || (cell !== null && typeof cell === 'object' && cell.bold);
  const style = bold ? ' s="1"' : '';
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return '<c r="' + ref + '"' + style + '><v>' + value + '</v></c>';
  }
  return '<c r="' + ref + '"' + style + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value) + '</t></is></c>';
}

function sheetXml(sheet) {
  const header_rows = Number(sheet.header_rows) || 0;
  const parts = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'];
  if (header_rows > 0) {
    parts.push('<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + header_rows + '" topLeftCell="A' + (header_rows + 1)
      + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>');
  }
  if (sheet.widths && sheet.widths.length > 0) {
    parts.push('<cols>' + sheet.widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (Number(w) || 10) + '" customWidth="1"/>').join('') + '</cols>');
  }
  parts.push('<sheetData>');
  (sheet.rows || []).forEach((row, r) => {
    const cells = (row || []).map((cell, c) => cellXml(cell, columnName(c) + (r + 1), r < header_rows)).join('');
    parts.push('<row r="' + (r + 1) + '">' + cells + '</row>');
  });
  parts.push('</sheetData></worksheet>');
  return parts.join('');
}

function workbookFiles(sheets) {
  const names = sheetNames(sheets.map(s => s.name));
  const files = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')
      + '</Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets>' + names.map((name, i) => '<sheet name="' + xmlEscape(name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets>'
      + '</workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('')
      + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      + '</Relationships>'],
    ['xl/styles.xml', STYLES],
  ];
  sheets.forEach((sheet, i) => files.push(['xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(sheet)]));
  return files;
}

// --- zip (método deflate, sem criptografia) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// Data e hora fixas (1/1/2026 00:00): o mesmo conteúdo gera o mesmo arquivo.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of files) {
    const name_bytes = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const compressed = zlib.deflateRawSync(data);
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);        // versão necessária
    local.writeUInt16LE(0x0800, 6);    // nomes em UTF-8
    local.writeUInt16LE(8, 8);         // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name_bytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name_bytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name_bytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name_bytes);

    offset += local.length + name_bytes.length + compressed.length;
  }
  const central_size = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central_size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function buildXlsx(sheets) {
  if (!Array.isArray(sheets) || sheets.length === 0) throw new Error('planilha sem abas');
  return zip(workbookFiles(sheets));
}

module.exports = { buildXlsx, columnName, sheetNames, xmlEscape, crc32 };
