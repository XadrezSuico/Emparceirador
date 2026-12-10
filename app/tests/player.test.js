const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrap, handlers, model, createEvent, createTournament, defaultCategory } = require('./helpers/setup');

let c;
let T;
let CAT;

before(async () => {
  c = await bootstrap();
  const event = await createEvent();
  T = await createTournament(c, event.uuid);
  CAT = await defaultCategory(c, T);
});

// Cria um torneio novo e devolve [torneio, categoria padrão].
async function newTournament() {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid);
  return [t, await defaultCategory(c, t)];
}

test('torneio novo já nasce com a categoria "Absoluto"', async () => {
  const list = await c.categories.listFromTournament(null, T);
  assert.deepEqual(list.categories.map((x) => x.name), ['Absoluto']);
});

test('ensureDefault cria "Absoluto" em torneio antigo sem categoria e não duplica', async () => {
  const [t, cat] = await newTournament();
  // Torneio antigo, de antes da categoria obrigatória (a tela não deixa apagar a única).
  await model('category.model').destroy({ where: { uuid: cat } });
  assert.equal((await c.categories.ensureDefaultCategory(null, t)).created, true);
  assert.equal((await c.categories.ensureDefaultCategory(null, t)).created, false);
  assert.equal((await c.categories.listFromTournament(null, t)).categories.length, 1);
});

test('categoria é obrigatória no cadastro', async () => {
  const r = await c.players.create(null, T, { name: 'Sem Categoria', category_uuid: '' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /Selecione a categoria/);
});

test('recusa categoria de outro torneio', async () => {
  const [, other_cat] = await newTournament();
  const r = await c.players.create(null, T, { name: 'Categoria Alheia', category_uuid: other_cat });
  assert.equal(r.ok, 0);
  assert.match(r.message, /não existe neste torneio/);
});

test('salva jogador com categoria', async () => {
  const r = await c.players.create(null, T, { name: 'Com Categoria', category_uuid: CAT });
  assert.equal(r.ok, 1, r.message);
  assert.equal((await c.players.get(null, r.data.uuid)).player.category_uuid, CAT);
});

test('edição exige categoria (inclusive para jogador antigo sem categoria)', async () => {
  const Players = model('player.basic.model');
  const legacy = await Players.create({ name: 'Antigo Sem Categoria', tournamentUuid: T, start_number: 50 });
  const player = (await c.players.get(null, legacy.uuid)).player;
  assert.equal((await c.players.update(null, { ...player, category_uuid: '' })).ok, 0);
  assert.equal((await c.players.update(null, { ...player, category_uuid: CAT })).ok, 1);
});

test('não apaga categoria com jogadores, mas apaga categoria vazia', async () => {
  const sub10 = await c.categories.create(null, T, { name: 'Sub-10', abbr: 'S10' });
  assert.equal((await c.players.create(null, T, { name: 'Criança', category_uuid: sub10.data.uuid })).ok, 1);
  const blocked = await c.categories.remove(null, sub10.data.uuid);
  assert.equal(blocked.ok, 0);
  assert.match(blocked.message, /1 jogador está nela/);

  const empty = await c.categories.create(null, T, { name: 'Sub-8', abbr: 'S08' });
  assert.equal((await c.categories.remove(null, empty.data.uuid)).ok, 1);
});

test('recusa categoria sem nome', async () => {
  const r = await c.categories.create(null, T, { name: '  ', abbr: 'X' });
  assert.equal(r.ok, 0);
  assert.match(r.message, /nome da categoria/);
});

test('recusa nome vazio com mensagem', async () => {
  const r = await c.players.create(null, T, { name: '   ', category_uuid: CAT });
  assert.equal(r.ok, 0);
  assert.match(r.message, /nome/i);
});

test('recusa nome repetido no mesmo torneio, ignorando espaços, maiúsculas e acentos', async () => {
  assert.equal((await c.players.create(null, T, { name: 'Ana Souza', category_uuid: CAT })).ok, 1);
  for (const name of ['Ana Souza', '  ana   SOUZA ', 'Âna Sóuza']) {
    const r = await c.players.create(null, T, { name, category_uuid: CAT });
    assert.equal(r.ok, 0, name);
    assert.match(r.message, /Já existe um jogador/);
  }
  assert.equal((await c.players.create(null, T, { name: 'José Silva', category_uuid: CAT })).ok, 1);
  assert.equal((await c.players.create(null, T, { name: 'jose silva', category_uuid: CAT })).ok, 0, 'mesmo nome sem acento');
});

test('data de nascimento: incompleta, inexistente ou no futuro é recusada com mensagem clara', async () => {
  for (const [borndate, pattern] of [['12/05', /incompleta/], ['31/02/1990', /inexistente/], ['99/99/9999', /inexistente/], ['01/01/2999', /inexistente|futuro/], ['01/01/2100', /futuro/]]) {
    const r = await c.players.create(null, T, { name: 'Data ' + borndate, category_uuid: CAT, borndate });
    assert.equal(r.ok, 0, borndate);
    assert.match(r.message, pattern, borndate);
  }
  const ok = await c.players.create(null, T, { name: 'Data Boa', category_uuid: CAT, borndate: '29/02/2000' });
  assert.equal(ok.ok, 1, ok.message);
  const p = (await c.players.get(null, ok.data.uuid)).player;
  assert.equal(p.borndate, '29/02/2000');
  // editar com data ruim também é recusado; em branco apaga a data
  assert.equal((await c.players.update(null, { ...p, borndate: '30/02/2000' })).ok, 0);
  assert.equal((await c.players.update(null, { ...p, borndate: '' })).ok, 1);
  assert.ok(!(await c.players.get(null, ok.data.uuid)).player.borndate, 'data apagada');
});

test('rating: texto ou negativo é recusado; em branco fica sem rating (antes virava o nº 1 na ordenação)', async () => {
  for (const fide_rating of ['abc', -50, '1850.5', 12000]) {
    const r = await c.players.create(null, T, { name: 'Rating ' + fide_rating, category_uuid: CAT, fide_rating });
    assert.equal(r.ok, 0, String(fide_rating));
    assert.match(r.message, /Rating FIDE inválido/);
  }
  const ok = await c.players.create(null, T, { name: 'Rating Texto Numero', category_uuid: CAT, fide_rating: ' 1850 ', nat_rating: '' });
  assert.equal(ok.ok, 1, ok.message);
  const p = (await c.players.get(null, ok.data.uuid)).player;
  assert.equal(p.fide_rating, 1850);
  assert.equal(p.nat_rating, null);
  assert.equal((await c.players.update(null, { ...p, fide_rating: '' })).ok, 1);
  assert.equal((await c.players.get(null, ok.data.uuid)).player.fide_rating, null);
});

test('rating apagado não vira cabeça de chave: quem fica sem rating vai para o fim da ordenação', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: 3, ordering_sequence: ['FIDE_RATING', 'ALPHABETICAL'] });
  const cat = await defaultCategory(c, t);
  for (const [name, fide_rating] of [['Forte', 2400], ['Medio', 1800], ['Apagado', 1500], ['Fraco', 1200]]) {
    await c.players.create(null, t, { name, category_uuid: cat, fide_rating });
  }
  const apagado = (await c.players.listFromTournament(null, t)).players.find((p) => p.name === 'Apagado');
  assert.equal((await c.players.update(null, { ...apagado, fide_rating: '' })).ok, 1);
  assert.equal((await c.rounds.generateRound(null, t)).ok, 1);
  const order = (await c.players.listFromTournament(null, t)).players.sort((a, b) => a.start_number - b.start_number).map((p) => p.name);
  assert.deepEqual(order, ['Forte', 'Medio', 'Fraco', 'Apagado']);
});

test('permite o mesmo nome em outro torneio', async () => {
  const [t, cat] = await newTournament();
  assert.equal((await c.players.create(null, t, { name: 'Ana Souza', category_uuid: cat })).ok, 1);
});

test('edição recusa nome de outro jogador, mas aceita manter o próprio nome', async () => {
  const r = await c.players.create(null, T, { name: 'Bruno Lima', category_uuid: CAT });
  const bruno = (await c.players.get(null, r.data.uuid)).player;
  assert.equal((await c.players.update(null, { ...bruno, name: 'ana souza' })).ok, 0);
  assert.equal((await c.players.update(null, { ...bruno, name: 'Bruno Lima' })).ok, 1);
});

test('número inicial não se repete depois de excluir um jogador', async () => {
  const [t, cat] = await newTournament();
  const ids = [];
  for (const name of ['A', 'B', 'C']) ids.push((await c.players.create(null, t, { name, category_uuid: cat })).data.uuid);
  await c.players.remove(null, ids[1], true);
  await c.players.create(null, t, { name: 'D', category_uuid: cat });
  const numbers = (await c.players.listFromTournament(null, t)).players.map((p) => p.start_number);
  assert.equal(new Set(numbers).size, numbers.length, 'números: ' + numbers.join(','));
});

test('reordenar funciona mesmo com nomes repetidos antigos no banco', async () => {
  const [t, cat] = await newTournament();
  await c.players.create(null, t, { name: 'Carlos', category_uuid: cat });
  const Players = model('player.basic.model');
  await Players.create({ name: 'Carlos', tournamentUuid: t, categoryUuid: cat, start_number: 99 }); // dado legado
  assert.equal((await c.players.reorderPlayers(null, t)).ok, 1);
  const numbers = (await c.players.listFromTournament(null, t)).players.map((p) => p.start_number).sort();
  assert.deepEqual(numbers, [1, 2]);
});

test('jogador com nome repetido antigo ainda pode ter outros dados editados', async () => {
  const [t, cat] = await newTournament();
  await c.players.create(null, t, { name: 'Daniel', category_uuid: cat });
  const Players = model('player.basic.model');
  const legacy = await Players.create({ name: 'Daniel', tournamentUuid: t, categoryUuid: cat, start_number: 2 }); // dado legado
  const player = (await c.players.get(null, legacy.uuid)).player;
  const r = await c.players.update(null, { ...player, club: { uuid: '', name: 'Clube Novo' } });
  assert.equal(r.ok, 1, r.message);
});

// --- Retirada e exclusão de jogador já emparceirado --------------------------

async function swissWith(names, rounds) {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: rounds });
  const cat = await defaultCategory(c, t);
  for (const name of names) await c.players.create(null, t, { name, category_uuid: cat });
  const players = (await c.players.listFromTournament(null, t)).players;
  return { t, cat, uuid: Object.fromEntries(players.map((p) => [p.name, p.uuid])) };
}
// Gera a rodada; quem estiver em `no_show` perde por W.O., o resto empata.
async function playRound(t, no_show = new Set()) {
  const g = await c.rounds.generateRound(null, t);
  assert.equal(g.ok, 1, g.message);
  const { pairings } = await c.pairings.listFromRound(null, g.data.uuid);
  for (const p of pairings.filter((x) => x.player_b_uuid)) {
    const a_out = no_show.has(p.player_a_uuid), b_out = no_show.has(p.player_b_uuid);
    const res = (a_out || b_out)
      ? { player_a_result: a_out ? 0 : 1, player_b_result: b_out ? 0 : 1, player_a_wo: a_out, player_b_wo: b_out }
      : { player_a_result: 0.5, player_b_result: 0.5, player_a_wo: false, player_b_wo: false };
    assert.equal((await c.pairings.update(null, { ...p, ...res, have_result: true }, true)).ok, 1);
  }
  return (await c.pairings.listFromRound(null, g.data.uuid)).pairings;
}
async function pointsByName(t) {
  const first = await c.rounds.getByNumber(null, t, 1);
  assert.equal((await c.rounds.updateStandings(null, first.round.uuid)).ok, 1);
  const last = await c.rounds.getLastRound(null, t);
  const st = (await c.standings.listFromRound(null, t, last.round.uuid)).standings;
  return Object.fromEntries(st.map((s) => [s.player.name, s.points]));
}

test('jogador já emparceirado não pode ser apagado: os adversários perderiam os pontos', async () => {
  const { t, uuid } = await swissWith(['A', 'B', 'C', 'D', 'E', 'F'], 4);
  await playRound(t, new Set([uuid.A]));
  await playRound(t, new Set([uuid.A]));
  const before = await pointsByName(t);

  const r = await c.players.remove(null, uuid.A);
  assert.equal(r.ok, 0);
  assert.match(r.message, /já foi emparceirado/);
  assert.match(r.message, /Retirar/);
  assert.ok((await c.players.get(null, uuid.A)).ok === 1, 'jogador continua cadastrado');
  assert.deepEqual(await pointsByName(t), before, 'ninguém perde pontos');
});

test('jogador sem partidas pode ser apagado; depois de desfazer a rodada também', async () => {
  const { t, cat, uuid } = await swissWith(['A', 'B', 'C', 'D'], 3);
  await c.players.create(null, t, { name: 'Engano', category_uuid: cat });
  const engano = (await c.players.listFromTournament(null, t)).players.find((p) => p.name === 'Engano');
  assert.equal((await c.players.remove(null, engano.uuid)).ok, 1, 'sem rodadas: apaga');

  await playRound(t);
  assert.equal((await c.players.remove(null, uuid.D)).ok, 0, 'emparceirado: recusa');
  assert.equal((await handlers['controller.rounds.unPairRound'](null, t, 1)).ok, 1);
  assert.equal((await c.players.remove(null, uuid.D)).ok, 1, 'rodada desfeita: apaga');
});

test('"Retirar": 2 W.O. seguidos, sai das rodadas restantes com 0 ponto e o torneio segue', async () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
  const rounds = 6;
  const { t, uuid } = await swissWith(names, rounds);
  await playRound(t, new Set([uuid.C]));
  await playRound(t, new Set([uuid.C]));
  const before = await pointsByName(t);

  const r = await c.players.withdraw(null, uuid.C);
  assert.equal(r.ok, 1, r.message);
  assert.deepEqual(r.data, { from: 3, to: rounds });
  const out = (await c.players.get(null, uuid.C)).player.rounds_out;
  for (let i = 3; i <= rounds; i++) assert.deepEqual([out[i].status, out[i].points], [false, 0], `rodada ${i}`);

  for (let round = 3; round <= rounds; round++) {
    const pairings = await playRound(t);
    const mine = pairings.filter((p) => p.player_a_uuid === uuid.C || p.player_b_uuid === uuid.C);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].bye_type, 'ABSENT', `rodada ${round}: só aparece como ausente`);
    assert.equal(Number(mine[0].player_a_result), 0);
  }
  const after = await pointsByName(t);
  assert.equal(after.C, 0);
  assert.equal(Object.keys(after).length, names.length, 'continua na classificação');
  // Quem venceu C por W.O. mantém esse ponto (o resto só empatou: +0,5 por rodada, ou 1 no bye).
  for (const n of names.filter((x) => x !== 'C')) assert.ok(after[n] >= before[n] + 2, `${n} não perdeu pontos`);
});

test('"Retirar" é recusado quando não há rodadas a emparceirar e fora do suíço', async () => {
  const { t, uuid } = await swissWith(['A', 'B', 'C', 'D'], 2);
  await playRound(t);
  await playRound(t);
  const r = await c.players.withdraw(null, uuid.A);
  assert.equal(r.ok, 0);
  assert.match(r.message, /não há rodadas/);
  assert.equal((await c.players.withdraw(null, 'nao-existe')).ok, 0);
});

test('emparceirar a 1ª rodada numera os jogadores pela ordenação do torneio (rating)', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: 3, ordering_sequence: ['FIDE_RATING', 'ALPHABETICAL'] });
  const cat = await defaultCategory(c, t);
  // Inscritos do mais fraco para o mais forte: sem a ordenação, o mais fraco seria o nº 1.
  for (const [name, rating] of [['Ana', 1000], ['Bia', 1200], ['Caio', 1400], ['Davi', 1600]]) {
    assert.equal((await c.players.create(null, t, { name, category_uuid: cat, fide_rating: rating })).ok, 1);
  }
  const g = await c.rounds.generateRound(null, t);
  assert.equal(g.ok, 1, g.message);
  const players = (await c.players.listFromTournament(null, t)).players;
  const by_number = players.sort((a, b) => a.start_number - b.start_number).map((p) => p.name);
  assert.deepEqual(by_number, ['Davi', 'Caio', 'Bia', 'Ana']);
});

test('depois da 1ª rodada os números iniciais não podem ser reordenados', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: 3 });
  const cat = await defaultCategory(c, t);
  for (const name of ['A', 'B', 'C', 'D']) await c.players.create(null, t, { name, category_uuid: cat });
  assert.equal((await c.rounds.generateRound(null, t)).ok, 1);
  const before = (await c.players.listFromTournament(null, t)).players.map((p) => [p.name, p.start_number]);
  const r = await c.players.reorderPlayers(null, t);
  assert.notEqual(r && r.ok, 1);
  assert.match(r.message, /não podem mais ser reordenados/);
  const after = (await c.players.listFromTournament(null, t)).players.map((p) => [p.name, p.start_number]);
  assert.deepEqual(after, before);
});

test('reordenar com a ordenação "Número inicial" mantém a ordem atual', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { ordering_sequence: ['START_NUMBER'] });
  const cat = await defaultCategory(c, t);
  for (const name of ['Zeca', 'Ana', 'Mia']) await c.players.create(null, t, { name, category_uuid: cat });
  assert.equal((await c.players.reorderPlayers(null, t)).ok, 1);
  const players = (await c.players.listFromTournament(null, t)).players.sort((a, b) => a.start_number - b.start_number);
  assert.deepEqual(players.map((p) => p.name), ['Zeca', 'Ana', 'Mia']);
});

test('Schüring: a 1ª rodada não muda a ordem dos números iniciais', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { tournament_type: 'SCHURING', rounds_number: null, ordering_sequence: ['FIDE_RATING'] });
  const cat = await defaultCategory(c, t);
  for (const [name, fide_rating] of [['Zeca', 1000], ['Ana', 1500], ['Mia', 2000]]) await c.players.create(null, t, { name, category_uuid: cat, fide_rating });
  const g = await c.rounds.generateRound(null, t);
  assert.equal(g.ok, 1, g.message);
  const players = (await c.players.listFromTournament(null, t)).players.sort((a, b) => a.start_number - b.start_number);
  assert.deepEqual(players.map((p) => p.name), ['Zeca', 'Ana', 'Mia']);
});

test('emparceiramento alternativo da 1ª rodada segue o número inicial mesmo com rating empatado', async () => {
  const bbp = require('../helpers/bbp-pairings.helper');
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: 3, ordering_sequence: ['FIDE_RATING'] });
  const cat = await defaultCategory(c, t);
  for (const name of ['Zeca', 'Ana', 'Mia', 'Bia']) await c.players.create(null, t, { name, category_uuid: cat });
  bbp.setEnabled(false);
  try {
    const g = await c.rounds.generateRound(null, t);
    assert.equal(g.ok, 1, g.message);
    const pairings = (await c.pairings.listFromRound(null, g.data.uuid)).pairings;
    const board = (n) => pairings.find((p) => p.number === n);
    // Sem rating: Ana=1, Bia=2, Mia=3, Zeca=4. Mesa 1: 1 x 3; mesa 2: 4 x 2.
    assert.deepEqual([board(1).player_a.name, board(1).player_b.name], ['Ana', 'Mia']);
    assert.deepEqual([board(2).player_a.name, board(2).player_b.name], ['Zeca', 'Bia']);
  } finally {
    bbp.setEnabled(true);
  }
});

test('suíço sem ordenação configurada: números pelo rating e, sem rating, em ordem alfabética', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: 3, ordering_sequence: [] });
  assert.deepEqual((await c.tournaments.get(null, t)).tournament.ordering_sequence, ['FIDE_RATING', 'NATIONAL_RATING', 'ALPHABETICAL']);
  // Torneio antigo, gravado sem ordenação.
  await model('tournament.basic.model').update({ ordering_sequence: [] }, { where: { uuid: t } });
  const cat = await defaultCategory(c, t);
  for (const [name, fide_rating] of [['Zeca', null], ['Bia', 1500], ['Ana', null], ['Caio', 1800]]) {
    await c.players.create(null, t, { name, category_uuid: cat, fide_rating });
  }
  assert.equal((await c.rounds.generateRound(null, t)).ok, 1);
  const players = (await c.players.listFromTournament(null, t)).players.sort((a, b) => a.start_number - b.start_number);
  assert.deepEqual(players.map((p) => p.name), ['Caio', 'Bia', 'Ana', 'Zeca']);
});

test('título, federação e sexo: gravados normalizados e levados no arquivo do evento', async () => {
  const [t, cat] = await newTournament();
  const r = await c.players.create(null, t, { name: 'Gisele', category_uuid: cat, title: 'wfm', federation: 'bra', sex: 'f' });
  assert.equal(r.ok, 1, r.message);
  let p = (await c.players.get(null, r.data.uuid)).player;
  assert.deepEqual([p.title, p.federation, p.sex], ['WFM', 'BRA', 'F']);
  const u = await c.players.update(null, { ...p, title: 'XYZ', federation: 'Brasil', sex: 'x' });
  assert.equal(u.ok, 1, u.message);
  p = (await c.players.get(null, r.data.uuid)).player;
  assert.deepEqual([p.title, p.federation, p.sex], [null, null, null], 'valores inválidos viram vazio');
  const PlayerDTO = require('../dto/player.dto');
  const file = await PlayerDTO.convertToFile({ ...p, title: 'IM', federation: 'ARG', sex: 'M' });
  assert.deepEqual([file.title, file.federation, file.sex], ['IM', 'ARG', 'M']);
});

test('bye pedido: limites do regulamento do torneio', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { rounds_number: 5, requested_bye_max: 1, requested_bye_last_rounds: 2 });
  const tournament = (await c.tournaments.get(null, t)).tournament;
  assert.deepEqual([tournament.requested_bye_points, tournament.requested_bye_max, tournament.requested_bye_last_rounds], [0.5, 1, 2]);
  const cat = await defaultCategory(c, t);
  const id = (await c.players.create(null, t, { name: 'Hugo', category_uuid: cat })).data.uuid;
  const p = (await c.players.get(null, id)).player;
  const out = (entries) => { const r = [...p.rounds_out]; for (const [round, points] of entries) r[round] = { status: false, points }; return r; };

  assert.equal((await c.players.update(null, { ...p, rounds_out: out([[2, 0.5]]) })).ok, 1, 'um bye de ½: permitido');
  let r = await c.players.update(null, { ...p, rounds_out: out([[1, 0.5], [2, 0.5]]) });
  assert.equal(r.ok, 0);
  assert.match(r.message, /no máximo 1 bye/);
  r = await c.players.update(null, { ...p, rounds_out: out([[4, 0.5]]) });
  assert.equal(r.ok, 0);
  assert.match(r.message, /2 últimas rodadas/);
  assert.equal((await c.players.update(null, { ...p, rounds_out: out([[2, 0.5], [4, 0], [5, 0]]) })).ok, 1, 'bye de 0 ponto no fim e retirada: permitidos');
});

test('todos-contra-todos já emparceirado não aceita novo jogador', async () => {
  const event = await createEvent();
  const t = await createTournament(c, event.uuid, { tournament_type: 'SCHURING', rounds_number: 0 });
  const cat = await defaultCategory(c, t);
  for (const name of ['A', 'B', 'C', 'D']) await c.players.create(null, t, { name, category_uuid: cat });
  assert.equal((await c.rounds.generateRound(null, t)).ok, 1);
  const r = await c.players.create(null, t, { name: 'Atrasado', category_uuid: cat });
  assert.equal(r.ok, 0);
  assert.match(r.message, /já foi emparceirado/);
});

test('a única categoria do torneio não pode ser apagada', async () => {
  const [t, cat] = await newTournament();
  const r = await c.categories.remove(null, cat);
  assert.equal(r.ok, 0);
  assert.match(r.message, /única categoria/);
  const extra = await c.categories.create(null, t, { name: 'Sub-12', abbr: 'S12' });
  assert.equal(extra.ok, 1);
  assert.equal((await c.categories.remove(null, extra.data.uuid)).ok, 1);
});

test('banco antigo: rating gravado como texto vira "sem rating" na inicialização', async () => {
  const { database } = require('./helpers/setup');
  const { cleanTextRatings } = require('../db/migrations');
  const [t, cat] = await newTournament();
  const r = await c.players.create(null, t, { name: 'Rating Antigo', category_uuid: cat, fide_rating: 1500, nat_rating: 1400 });
  await database.query("UPDATE players SET fide_rating = '', nat_rating = 'abc' WHERE uuid = ?", { replacements: [r.data.uuid] });
  assert.deepEqual(await cleanTextRatings(database), ['players.fide_rating (texto -> sem rating)', 'players.nat_rating (texto -> sem rating)']);
  const p = (await c.players.get(null, r.data.uuid)).player;
  assert.equal(p.fide_rating, null);
  assert.equal(p.nat_rating, null);
  assert.deepEqual(await cleanTextRatings(database), [], 'segunda execução não muda nada');
});
