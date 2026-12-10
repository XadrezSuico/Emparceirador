const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bergerTable, bergerRounds } = require('../helpers/berger.helper');

// Tabelas oficiais da FIDE (Handbook C.05, Anexo 1), [brancas, negras] por mesa.
const FIDE = {
  4: [
    [[1, 4], [2, 3]],
    [[4, 3], [1, 2]],
    [[2, 4], [3, 1]],
  ],
  6: [
    [[1, 6], [2, 5], [3, 4]],
    [[6, 4], [5, 3], [1, 2]],
    [[2, 6], [3, 1], [4, 5]],
    [[6, 5], [1, 4], [2, 3]],
    [[3, 6], [4, 2], [5, 1]],
  ],
  8: [
    [[1, 8], [2, 7], [3, 6], [4, 5]],
    [[8, 5], [6, 4], [7, 3], [1, 2]],
    [[2, 8], [3, 1], [4, 7], [5, 6]],
    [[8, 6], [7, 5], [1, 4], [2, 3]],
    [[3, 8], [4, 2], [5, 1], [6, 7]],
    [[8, 7], [1, 6], [2, 5], [3, 4]],
    [[4, 8], [5, 3], [6, 2], [7, 1]],
  ],
};

for (const n of [4, 6, 8]) {
  test(`tabela de Berger com ${n} jogadores igual à da FIDE`, () => {
    assert.deepEqual(bergerTable(n), FIDE[n]);
  });
}

for (const n of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) {
  test(`${n} jogadores: todos se enfrentam uma vez, cores equilibradas, uma folga por rodada se ímpar`, () => {
    const players = Array.from({ length: n }, (_, i) => ({ uuid: 'p' + (i + 1) }));
    const rounds = bergerRounds(players);
    const even = n % 2 === 0 ? n : n + 1;
    assert.equal(rounds.length, even - 1);

    const met = new Set();
    const colors = new Map(players.map((p) => [p.uuid, []]));
    for (const round of rounds) {
      const seen = new Set();
      let byes = 0;
      for (const game of round) {
        for (const p of game) {
          assert.ok(!seen.has(p.uuid), 'jogador repetido na rodada');
          seen.add(p.uuid);
        }
        if (game.length === 1) { byes++; continue; }
        const key = [game[0].uuid, game[1].uuid].sort().join('|');
        assert.ok(!met.has(key), 'confronto repetido');
        met.add(key);
        colors.get(game[0].uuid).push('w');
        colors.get(game[1].uuid).push('b');
      }
      assert.equal(seen.size, n);
      assert.equal(byes, n % 2);
      // A folga fica na última mesa.
      if (byes) assert.equal(round[round.length - 1].length, 1);
    }
    assert.equal(met.size, n * (n - 1) / 2);
    for (const [, list] of colors) {
      const whites = list.filter((c) => c === 'w').length;
      assert.ok(Math.abs(whites - (list.length - whites)) <= 1, 'cores desequilibradas');
    }
  });
}

// --- Turno e returno ---
const { doubleBergerTable } = require('../helpers/berger.helper');

function colorSequences(rounds, n) {
  const seq = new Map(Array.from({ length: n }, (_, i) => [i + 1, []]));
  for (const games of rounds) {
    for (const [white, black] of games) {
      if (white > n || black > n) continue; // folga
      seq.get(white).push('w');
      seq.get(black).push('b');
    }
  }
  return seq;
}

test('turno e returno: 1º turno com as duas últimas rodadas invertidas (C.05, Anexo 1)', () => {
  const table = doubleBergerTable(6);
  assert.equal(table.length, 10);
  assert.deepEqual(table.slice(0, 5), [FIDE[6][0], FIDE[6][1], FIDE[6][2], FIDE[6][4], FIDE[6][3]]);
  // Returno: rodadas da tabela na ordem original, cores trocadas.
  assert.deepEqual(table[5], [[6, 1], [5, 2], [4, 3]]);
});

for (let n = 2; n <= 40; n++) {
  test(`turno e returno com ${n} jogadores: cada par joga duas vezes, uma com cada cor, nunca 3 cores iguais seguidas`, () => {
    const table = doubleBergerTable(n);
    const even = n % 2 === 0 ? n : n + 1;
    assert.equal(table.length, 2 * (even - 1));
    const games = new Map();
    for (const round of table) {
      for (const [white, black] of round) {
        if (white > n || black > n) continue;
        const key = Math.min(white, black) + '-' + Math.max(white, black);
        games.set(key, [...(games.get(key) || []), white]);
      }
    }
    assert.equal(games.size, n * (n - 1) / 2);
    for (const [key, whites] of games) {
      assert.equal(whites.length, 2, key);
      assert.notEqual(whites[0], whites[1], key + ': cada um joga uma vez de brancas');
    }
    for (const [player, seq] of colorSequences(table, n)) {
      assert.ok(!/www|bbb/.test(seq.join('')), `jogador ${player}: ${seq.join('')}`);
    }
  });
}
