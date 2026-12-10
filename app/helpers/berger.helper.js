// Tabelas de Berger da FIDE para torneios todos-contra-todos (Handbook C.05,
// Anexo 1). Substitui a biblioteca robin-js, que não seguia as tabelas: o
// jogador nº 1 jogava de brancas em todas as rodadas.
//
// Com n jogadores (n par; se ímpar, acrescenta-se um "jogador" fictício n+1 e
// quem o enfrenta folga), há n-1 rodadas. Na rodada r:
//   - mesa 1: o jogador n enfrenta x, com 2x ≡ r+1 (mod n-1); n joga de brancas
//     nas rodadas pares e de negras nas ímpares;
//   - mesa k (k = 2..n/2): brancas = ((k-1) + (r-1)·n/2) mod (n-1) + 1 e
//     negras = o jogador y com brancas + y ≡ r+1 (mod n-1).
// Conferido com as tabelas oficiais de 4, 6 e 8 jogadores (tests/berger.test.js).

function modBase(value, base) {
  // Resto em 1..base (0 vira base).
  const r = ((value % base) + base) % base;
  return r === 0 ? base : r;
}

// Devolve as rodadas como pares de números (1..n), [brancas, negras].
function bergerTable(players_count) {
  const n = (players_count % 2 === 0) ? players_count : players_count + 1;
  if (n < 2) return [];
  const m = n - 1;
  const rounds = [];
  for (let r = 1; r <= m; r++) {
    const games = [];
    // Mesa 1: jogador n contra x, 2x ≡ r+1 (mod m).
    let x = 1;
    while (modBase(2 * x, m) !== modBase(r + 1, m)) x++;
    games.push((r % 2 === 0) ? [n, x] : [x, n]);
    for (let k = 2; k <= n / 2; k++) {
      const white = ((k - 1) + (r - 1) * (n / 2)) % m + 1;
      const black = modBase(r + 1 - white, m);
      games.push([white, black]);
    }
    rounds.push(games);
  }
  return rounds;
}

// Turno e returno (C.05, Anexo 1: "para um torneio em dois turnos recomenda-se
// inverter a ordem das duas últimas rodadas do primeiro turno", para evitar três
// partidas seguidas com a mesma cor). O texto não diz como fica o returno: aqui
// ele repete as rodadas da tabela na ordem original, com as cores trocadas.
// Assim ninguém joga três vezes seguidas com a mesma cor (conferido de 2 a 40
// jogadores em tests/berger.test.js); repetir o primeiro turno já invertido
// daria três cores iguais com 4 jogadores.
function doubleBergerTable(players_count) {
  const table = bergerTable(players_count);
  const m = table.length;
  const first = (m >= 2) ? [...table.slice(0, m - 2), table[m - 1], table[m - 2]] : table;
  const second = table.map(games => games.map(([white, black]) => [black, white]));
  return [...first, ...second];
}

// Rodadas com os jogadores (na ordem dos números de sorteio). Cada mesa é
// [brancas, negras]; a folga (número ímpar de jogadores) é [jogador], no fim.
// double: turno e returno.
function bergerRounds(players, { double = false } = {}) {
  const count = players.length;
  const table = double ? doubleBergerTable(count) : bergerTable(count);
  return table.map((games) => {
    const round = [];
    let bye = null;
    for (const [white, black] of games) {
      if (white > count) bye = [players[black - 1]];
      else if (black > count) bye = [players[white - 1]];
      else round.push([players[white - 1], players[black - 1]]);
    }
    if (bye) round.push(bye);
    return round;
  });
}

module.exports = { bergerTable, doubleBergerTable, bergerRounds };
