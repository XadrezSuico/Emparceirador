import { Pipe, PipeTransform } from '@angular/core';

// Nome do jogador como o torneio pede: "Sobrenome, Nome" se a opção
// names_surname_first estiver ligada, senão como foi cadastrado.
// Mesma regra de app/helpers/name.helper.js (FIDE TRF e ABNT NBR 6023):
// "William Nascimento Oliveira" -> "Oliveira, William Nascimento";
// Filho/Júnior/Neto/Sobrinho ficam com o sobrenome; nome com vírgula não muda.
const SUFFIXES = new Set(['filho', 'filha', 'junior', 'júnior', 'jr', 'jr.', 'neto', 'neta', 'sobrinho', 'sobrinha']);

export function surnameFirst(name: unknown): string {
  const text = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!text || text.includes(',')) return text;
  const parts = text.split(' ');
  if (parts.length < 2) return text;
  let k = parts.length - 1;
  if (k >= 2 && SUFFIXES.has(parts[k].toLowerCase())) k--;
  return parts.slice(k).join(' ') + ', ' + parts.slice(0, k).join(' ');
}

@Pipe({ name: 'playerName', standalone: true })
export class PlayerNamePipe implements PipeTransform {
  transform(name: unknown, tournament?: { names_surname_first?: boolean } | null): string {
    return (tournament && tournament.names_surname_first === true) ? surnameFirst(name) : String(name ?? '');
  }
}
