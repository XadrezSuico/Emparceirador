module.exports.convertToSql = (date_from) => {
  if (date_from){
    let parts = date_from.split("/");

    return parts[2].concat("-").concat(parts[1]).concat("-").concat(parts[0]);
  }
  return null;
}
module.exports.convertToBr = (date_from) => {
  if(date_from !== 'Invalid date'){
    let parts = date_from.split("-");

    return parts[2].concat("/").concat(parts[1]).concat("/").concat(parts[0]);
  }
  return '';
}

// Confere uma data digitada na tela (DD/MM/AAAA). Antes, data incompleta dava
// erro sem explicação ("Cannot read properties of undefined"), 31/02 virava
// 03/03 e 99/99/9999 era apagada sem aviso.
// Devolve { ok: 1, sql: 'AAAA-MM-DD' ou null (em branco) } ou { ok: 0, message }.
// label: nome do campo na mensagem (ex.: "Data de nascimento").
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

function parseBr(value, label) {
  const text = (value === null || value === undefined) ? '' : String(value).trim();
  if (text === '') return { ok: 1, sql: null };
  const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) {
    return { ok: 0, message: label.concat(" incompleta ou inválida (\"").concat(text).concat("\"). Use DD/MM/AAAA, por exemplo 05/03/2026, ou deixe em branco.") };
  }
  const day = Number(m[1]), month = Number(m[2]), year = Number(m[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < MIN_YEAR || year > MAX_YEAR || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return { ok: 0, message: label.concat(" inexistente: ").concat(text).concat(".") };
  }
  const pad = (n) => String(n).padStart(2, '0');
  return { ok: 1, sql: String(year).concat('-', pad(month), '-', pad(day)) };
}
module.exports.parseBr = parseBr;

// Hoje no fuso do computador, em AAAA-MM-DD.
function todaySql(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return String(now.getFullYear()).concat('-', pad(now.getMonth() + 1), '-', pad(now.getDate()));
}
module.exports.todaySql = todaySql;

// Data de nascimento: formato e data existentes, e não pode ser depois de hoje.
module.exports.validateBorndate = (value, now = new Date()) => {
  const parsed = parseBr(value, "Data de nascimento");
  if (parsed.ok !== 1 || parsed.sql === null) return parsed;
  if (parsed.sql > todaySql(now)) {
    return { ok: 0, message: "Data de nascimento no futuro: ".concat(String(value).trim()).concat(".") };
  }
  return parsed;
};

// Período do evento: cada data no formato certo e a final não antes da inicial.
module.exports.validateEventDates = (date_start, date_finish) => {
  const start = parseBr(date_start, "Data inicial");
  if (start.ok !== 1) return start;
  const finish = parseBr(date_finish, "Data final");
  if (finish.ok !== 1) return finish;
  if (start.sql && finish.sql && finish.sql < start.sql) {
    return { ok: 0, message: "A data final (".concat(String(date_finish).trim()).concat(") é anterior à data inicial (").concat(String(date_start).trim()).concat(").") };
  }
  return { ok: 1, date_start: start.sql, date_finish: finish.sql };
};
