// Nome do jogador no formato "Sobrenome, Nome", como pede a FIDE no TRF
// (C.04 Anexo 2, colunas 15-47: "Lastname, Firstname") e como a norma
// brasileira de referências (ABNT NBR 6023) ordena os nomes:
//
//   "William Nascimento Oliveira" -> "Oliveira, William Nascimento"
//   "William Nascimento"          -> "Nascimento, William"
//   "José Almeida Filho"          -> "Almeida Filho, José"  (Filho, Júnior, Neto,
//                                    Sobrinho ficam com o sobrenome)
//   "João da Silva"               -> "Silva, João da"       (partícula fica no fim)
//   "Oliveira, William"           -> sem mudança (já tem vírgula)
//   "Pelé"                        -> sem mudança (uma palavra só)
//
// O nome cadastrado não muda: é só a forma de mostrar (ou exportar).
// A mesma regra está em src/app/shared/pipes/player-name.pipe.ts (telas).

const SUFFIXES = new Set(['filho', 'filha', 'junior', 'júnior', 'jr', 'jr.', 'neto', 'neta', 'sobrinho', 'sobrinha']);

function surnameFirst(name) {
  const text = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
  if (!text || text.includes(',')) return text;
  const parts = text.split(' ');
  if (parts.length < 2) return text;
  let k = parts.length - 1;
  if (k >= 2 && SUFFIXES.has(parts[k].toLowerCase())) k--;
  return parts.slice(k).join(' ') + ', ' + parts.slice(0, k).join(' ');
}

// Nome para mostrar no torneio: "Sobrenome, Nome" se o torneio pede, senão como cadastrado.
function displayName(name, tournament) {
  return (tournament && tournament.names_surname_first === true) ? surnameFirst(name) : String(name == null ? '' : name);
}

module.exports = { surnameFirst, displayName };
