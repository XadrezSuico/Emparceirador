const { test, before } = require('node:test');
// O teste de estresse emparceira centenas de rodadas: sem as cópias automáticas.
process.env.XZ_BACKUP_DIR = 'off';
const assert = require('node:assert/strict');
const { bootstrap, model, createEvent, createTournament, defaultCategory } = require('./helpers/setup');
const rules = require('../helpers/swiss-rules.helper');
const bbp = require('../helpers/bbp-pairings.helper');

// Os testes de torneio rodam com os dois motores: o bbpPairings (Windows/Linux
// 64 bits) e o emparceiramento próprio.
const ENGINES = [['próprio', false]].concat(bbp.executablePath() ? [['bbpPairings', true]] : []);

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

const P = (id, colors = [], extra = {}) => ({ id, score: 0, rank: id, receivedBye: false, avoid: [], colors, ...extra });

test('cor obrigatória: nunca 3 iguais seguidas nem diferença acima de 2', () => {
  assert.equal(rules.absoluteColor(['w', 'w']), 'b');
  assert.equal(rules.absoluteColor(['b', 'b']), 'w');
  assert.equal(rules.absoluteColor(['w', 'b', 'w', 'w']), 'b'); // ww no fim
  assert.equal(rules.absoluteColor(['w', 'b', 'w']), null);
  assert.equal(rules.absoluteColor(['w', 'w', 'b', 'w', 'b', 'w']), 'b'); // diferença +2
  assert.equal(rules.colorAllowed(['w', 'w'], 'w'), false);
  assert.equal(rules.colorAllowed(['w', 'b', 'w', 'w', 'b', 'w'], 'w'), false); // diferença iria a +3
  assert.equal(rules.colorAllowed(['b', 'w'], 'w'), true);
});

test('quem joga de Brancas: cor obrigatória, depois quem jogou menos de Brancas, depois alterna', () => {
  const ids = (pair) => pair.map(p => p.id);
  assert.deepEqual(ids(rules.assignColors(P(1, ['w', 'w']), P(2, ['b', 'w']))), [2, 1]);
  assert.deepEqual(ids(rules.assignColors(P(1, ['w']), P(2, ['b', 'b']))), [2, 1]);
  assert.deepEqual(ids(rules.assignColors(P(1, ['w', 'b', 'w']), P(2, ['b', 'w', 'b']))), [2, 1]);
  assert.deepEqual(ids(rules.assignColors(P(1, ['w', 'b']), P(2, ['b', 'w']))), [1, 2]); // alterna: 1 jogou a última de Negras
  assert.deepEqual(ids(rules.assignColors(P(1, [], { score: 2 }), P(2, [], { score: 4 }))), [2, 1]);
  // O caso que a biblioteca errava: diferença favorece o outro, mas um tem "bb".
  assert.deepEqual(ids(rules.assignColors(P(1, ['w', 'w', 'w', 'b', 'b']), P(2, ['b', 'b', 'w']))), [1, 2]);
});

test('não se enfrentam: já jogaram, ou os dois precisam da mesma cor', () => {
  assert.equal(rules.canMeet(P(1, ['w', 'w']), P(2, ['b', 'w', 'w'])), false);
  assert.equal(rules.canMeet(P(1, ['w', 'w']), P(2, ['b', 'b'])), true);
  assert.equal(rules.canMeet(P(1, [], { avoid: [2] }), P(2)), false);
});

test('checkRound recusa revanche, segundo bye, cor proibida e bye a mais ou a menos', () => {
  const players = [P(1, ['w']), P(2, ['b'], { avoid: [3] }), P(3, ['w'], { avoid: [2] })];
  assert.equal(rules.checkRound(players, [[2, 1]], 3), null);
  assert.match(rules.checkRound(players, [[2, 3]], 1), /revanche/);
  assert.match(rules.checkRound([P(1), P(2), P(3, [], { receivedBye: true })], [[1, 2]], 3), /bye/);
  assert.match(rules.checkRound([P(1, ['w', 'w']), P(2)], [[1, 2]], null), /cor/);
  assert.match(rules.checkRound([P(1), P(2), P(3)], [[1, 2]], null), /sem emparceiramento/);
  assert.match(rules.checkRound([P(1), P(2)], [[1, 2]], 1), /duas vezes/);
});

test('exceção de cor da FIDE: só na última rodada, só para os líderes e só com a opção ligada', () => {
  // Torneio de 4 rodadas, emparceirando a 4ª: até ali eram possíveis 3 pontos,
  // então líder é quem tem mais de 1,5.
  const players = [
    P(1, ['w', 'w'], { score: 2.5 }),
    P(2, ['b', 'w'], { score: 2 }),
    P(3, ['w', 'b'], { score: 1.5 }),
    P(4, ['b', 'b'], { score: 0 }),
  ];
  const exempt = rules.colorExemptIds(players, 4, 4, true);
  assert.deepEqual([...exempt].sort(), [1, 2]);
  assert.equal(rules.colorExemptIds(players, 4, 4, false).size, 0, 'opção desligada');
  assert.equal(rules.colorExemptIds(players, 3, 4, true).size, 0, 'não é a última rodada');

  // Os líderes se enfrentam e o 1 (ww) joga de Brancas pela 3ª vez seguida.
  const pairs = [[1, 2], [4, 3]];
  assert.match(rules.checkRound(players, pairs, null), /cor/, 'sem a exceção: recusado');
  assert.equal(rules.checkRound(players, pairs, null, { colorExempt: exempt }), null, 'com a exceção: aceito');
  // Partida de líder contra não líder: a repetição pode cair no não líder (C3).
  assert.match(rules.checkRound(players, [[1, 4], [2, 3]], null), /cor/);
  assert.equal(rules.checkRound(players, [[1, 4], [2, 3]], null, { colorExempt: exempt }), null);
  // Entre dois não líderes a regra continua: o 4 (bb) não joga de Negras de novo contra o 3.
  assert.match(rules.checkRound(players, [[1, 2], [3, 4]], null, { colorExempt: exempt }), /Negras/);
});

test('opção da exceção de cor: desligada por padrão, gravada e alterada', async () => {
  const T = await createTournament(c, event.uuid, { name: 'Exceção FIDE', rounds_number: 3 });
  assert.equal((await c.tournaments.get(null, T)).tournament.fide_color_exception, false);
  const tournament = (await c.tournaments.get(null, T)).tournament;
  assert.equal((await c.tournaments.update(null, T, { ...tournament, fide_color_exception: true })).ok, 1);
  assert.equal((await c.tournaments.get(null, T)).tournament.fide_color_exception, true);
  const T2 = await createTournament(c, event.uuid, { name: 'Exceção FIDE ligada', rounds_number: 3, fide_color_exception: true });
  assert.equal((await c.tournaments.get(null, T2)).tournament.fide_color_exception, true);
});

test('limite de rodadas: n - 1 com número par, n com número ímpar', () => {
  assert.deepEqual([2, 3, 4, 5, 10, 11].map(rules.maxSwissRounds), [1, 3, 3, 5, 9, 11]);
  assert.equal(rules.roundsNumberProblem(3, 3), null);
  assert.match(rules.roundsNumberProblem(10, 3), /Com 3 jogadores, o suíço comporta no máximo 3 rodadas/);
});

async function createPlayers(T, n) {
  const category_uuid = await defaultCategory(c, T);
  for (let i = 0; i < n; i++) {
    const r = await c.players.create(null, T, { name: 'Jogador ' + i, category_uuid });
    assert.equal(r.ok, 1, r.message);
  }
}

// Gerador determinístico para os resultados (o emparceiramento continua aleatório).
function seeded(seed) {
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

// Lança resultados e devolve as mesas da rodada.
async function playRound(round_uuid, random) {
  const { pairings } = await c.pairings.listFromRound(null, round_uuid);
  for (const p of pairings) {
    if (!p.player_b_uuid) continue;
    const x = random();
    const [a, b] = x < 0.4 ? [1, 0] : x < 0.8 ? [0, 1] : [0.5, 0.5];
    const r = await c.pairings.update(null, { ...p, player_a_result: a, player_b_result: b, player_a_wo: false, player_b_wo: false, have_result: true }, true);
    assert.equal(r.ok, 1);
  }
  return pairings;
}

// Confere, rodada a rodada, as regras obrigatórias no que foi gravado.
function assertRules(history) {
  const met = new Set();
  const byes = new Map();
  const colors = new Map();
  for (const pairings of history) {
    for (const p of pairings) {
      if (!p.player_b_uuid) {
        if (p.bye_type === 'PAB') {
          assert.ok(!byes.has(p.player_a_uuid), 'jogador recebeu o bye duas vezes');
          byes.set(p.player_a_uuid, true);
        }
        continue;
      }
      const key = [p.player_a_uuid, p.player_b_uuid].sort().join('|');
      assert.ok(!met.has(key), 'revanche');
      met.add(key);
      for (const [uuid, color] of [[p.player_a_uuid, 'w'], [p.player_b_uuid, 'b']]) {
        const list = colors.get(uuid) || [];
        assert.ok(rules.colorAllowed(list, color), 'cor proibida: ' + list.join('') + '+' + color);
        list.push(color);
        colors.set(uuid, list);
      }
    }
  }
}

test('3 jogadores e 10 rodadas: recusa antes da 1ª rodada, explicando o limite', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 10 });
  await createPlayers(T, 3);
  const r = await c.rounds.generateRound(null, T);
  assert.equal(r.ok, 0);
  assert.match(r.message, /no máximo 3 rodadas/);
  assert.equal((await model('round.basic.model').count({ where: { tournamentUuid: T } })), 0);
});

for (const [engine, use_bbp] of ENGINES) {
test('[' + engine + '] 3 jogadores e 3 rodadas: cada um enfrenta os outros dois e recebe exatamente um bye', async () => {
  bbp.setEnabled(use_bbp);
  for (let run = 0; run < 5; run++) {
    const T = await createTournament(c, event.uuid, { rounds_number: 3 });
    await createPlayers(T, 3);
    const random = seeded(run + 1);
    const history = [];
    for (let round = 1; round <= 3; round++) {
      const g = await c.rounds.generateRound(null, T);
      assert.equal(g.ok, 1, 'rodada ' + round + ': ' + g.message);
      history.push(await playRound(g.data.uuid, random));
    }
    assertRules(history);
    const byes = history.flat().filter(p => !p.player_b_uuid).map(p => p.player_a_uuid);
    assert.equal(new Set(byes).size, 3, 'cada jogador fica de bye uma vez');
  }
  bbp.setEnabled(true);
});

test('[' + engine + '] simulação: em todas as rodadas geradas valem as regras; com rodadas folgadas o torneio sempre termina', async () => {
  bbp.setEnabled(use_bbp);
  let completed = 0;
  let stuck = 0;
  for (const n of [4, 5, 6, 7, 8, 9, 11, 14]) {
    for (const rounds of [Math.ceil(n / 2), rules.maxSwissRounds(n)]) {
      const T = await createTournament(c, event.uuid, { rounds_number: rounds });
      await createPlayers(T, n);
      const random = seeded(n * 100 + rounds);
      const history = [];
      let finished = true;
      for (let round = 1; round <= rounds; round++) {
        const g = await c.rounds.generateRound(null, T);
        if (g.ok !== 1) {
          // Perto do limite o suíço pode travar: precisa ser uma mensagem clara,
          // sem nada gravado pela metade.
          assert.match(g.message, /Não foi possível emparceirar a rodada/);
          assert.equal((await model('round.basic.model').count({ where: { tournamentUuid: T } })), round - 1);
          assert.ok(rounds > Math.ceil(n / 2), 'travou com ' + n + ' jogadores em ' + rounds + ' rodadas: ' + g.message);
          finished = false;
          break;
        }
        history.push(await playRound(g.data.uuid, random));
      }
      assertRules(history);
      if (finished) completed++; else stuck++;
    }
  }
  assert.ok(completed >= 8, 'terminados: ' + completed + ', travados: ' + stuck);
  bbp.setEnabled(true);
});
}
