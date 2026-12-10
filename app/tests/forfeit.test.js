const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const Sequelize = require('sequelize');
const { bootstrap, createEvent, createTournament, defaultCategory } = require('./helpers/setup');
const { runMigrations } = require('../db/migrations');

let c;
let event;

before(async () => {
  c = await bootstrap();
  event = await createEvent();
});

test('migração adiciona as colunas novas em banco antigo, com os padrões', async () => {
  // Banco "antigo": tabelas sem as colunas novas.
  const legacy = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
  await legacy.query('CREATE TABLE tournaments (uuid TEXT PRIMARY KEY, name TEXT NOT NULL)');
  await legacy.query('CREATE TABLE pairings (uuid TEXT PRIMARY KEY, number INTEGER NOT NULL)');
  await legacy.query('CREATE TABLE players (uuid TEXT PRIMARY KEY, name TEXT NOT NULL)');
  await legacy.query('CREATE TABLE categories (uuid TEXT PRIMARY KEY, name TEXT NOT NULL)');
  await legacy.query("INSERT INTO tournaments (uuid, name) VALUES ('t1', 'Antigo')");
  await legacy.query("INSERT INTO pairings (uuid, number) VALUES ('p1', 1)");

  assert.deepEqual(await runMigrations(legacy), ['tournaments.forfeit_win_points', 'tournaments.bye_points', 'tournaments.fide_color_exception', 'tournaments.initial_color',
    'tournaments.requested_bye_points', 'tournaments.requested_bye_max', 'tournaments.requested_bye_last_rounds',
    'tournaments.general_prizes', 'tournaments.prize_policy',
    'tournaments.acceleration', 'tournaments.acceleration_ga_size', 'tournaments.acceleration_rounds',
    'tournaments.double_round_robin', 'tournaments.names_surname_first', 'categories.prizes',
    'players.title', 'players.federation', 'players.sex', 'pairings.bye_type']);
  const [legacy_bye] = await legacy.query("SELECT requested_bye_points FROM tournaments WHERE uuid = 't1'");
  assert.equal(legacy_bye[0].requested_bye_points, 0, 'torneios antigos: bye pedido sugere 0 ponto, como antes');
  const [rows] = await legacy.query("SELECT forfeit_win_points, bye_points, fide_color_exception FROM tournaments WHERE uuid = 't1'");
  assert.equal(rows[0].forfeit_win_points, 1);
  assert.equal(rows[0].bye_points, 1);
  assert.equal(rows[0].fide_color_exception, 0, 'exceção de cor da FIDE desligada nos torneios antigos');
  const [pairings] = await legacy.query("SELECT bye_type FROM pairings WHERE uuid = 'p1'");
  assert.equal(pairings[0].bye_type, null);

  assert.deepEqual(await runMigrations(legacy), [], 'segunda execução não faz nada');
});

test('pontos da vitória por W.O.: padrão 1, configurável e validado', async () => {
  const t_default = await createTournament(c, event.uuid);
  assert.equal((await c.tournaments.get(null, t_default)).tournament.forfeit_win_points, 1);

  const t_half = await createTournament(c, event.uuid, { forfeit_win_points: 0.5 });
  const half = (await c.tournaments.get(null, t_half)).tournament;
  assert.equal(half.forfeit_win_points, 0.5);

  assert.equal((await c.tournaments.update(null, t_half, { ...half, forfeit_win_points: 0 })).ok, 1);
  assert.equal((await c.tournaments.get(null, t_half)).tournament.forfeit_win_points, 0);

  const t_invalid = await createTournament(c, event.uuid, { forfeit_win_points: 7 });
  assert.equal((await c.tournaments.get(null, t_invalid)).tournament.forfeit_win_points, 1);
});

// Com 2 jogadores o suíço comporta 1 rodada; a 2ª é liberada editando o torneio
// depois da 1ª (o limite só é conferido antes da 1ª rodada).
async function allowSecondRound(T) {
  const { tournament } = await c.tournaments.get(null, T);
  const r = await c.tournaments.update(null, T, { ...tournament, rounds_number: 2 });
  assert.equal(r.ok, 1, r.message);
}

test('W.O. não conta como partida jogada: os mesmos jogadores podem se enfrentar de novo (FIDE C.04.2 3.5)', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 1 });
  const category_uuid = await defaultCategory(c, T);
  for (const name of ['Presente', 'Faltou']) {
    assert.equal((await c.players.create(null, T, { name, category_uuid })).ok, 1);
  }

  const round1 = await c.rounds.generateRound(null, T);
  const [pairing] = (await c.pairings.listFromRound(null, round1.data.uuid)).pairings;
  // Brancas vencem por W.O. (negras não compareceram).
  await c.pairings.update(null, { ...pairing, player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: true, have_result: true }, true);

  // Antes desta mudança a rodada 2 era impossível (os dois "já tinham jogado").
  await allowSecondRound(T);
  const round2 = await c.rounds.generateRound(null, T);
  assert.equal(round2.ok, 1, round2.message);
  const [again] = (await c.pairings.listFromRound(null, round2.data.uuid)).pairings;
  assert.deepEqual([again.player_a_uuid, again.player_b_uuid].sort(), [pairing.player_a_uuid, pairing.player_b_uuid].sort());
});

test('partida jogada continua impedindo o reencontro', async () => {
  const T = await createTournament(c, event.uuid, { rounds_number: 1 });
  const category_uuid = await defaultCategory(c, T);
  for (const name of ['Um', 'Dois']) await c.players.create(null, T, { name, category_uuid });
  const round1 = await c.rounds.generateRound(null, T);
  const [pairing] = (await c.pairings.listFromRound(null, round1.data.uuid)).pairings;
  await c.pairings.update(null, { ...pairing, player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: false, have_result: true }, true);
  await allowSecondRound(T);
  assert.equal((await c.rounds.generateRound(null, T)).ok, 0);
});

test('mudar os pontos do bye e do W.O. com o torneio em andamento vale para as rodadas já jogadas', async () => {
  const event = await createEvent();
  const T = await createTournament(c, event.uuid, { rounds_number: 3 });
  const cat = await defaultCategory(c, T);
  for (const name of ['A', 'B', 'C', 'D', 'E']) await c.players.create(null, T, { name, category_uuid: cat });
  const g = await c.rounds.generateRound(null, T);
  assert.equal(g.ok, 1, g.message);
  const list = (await c.pairings.listFromRound(null, g.data.uuid)).pairings;
  const games = list.filter((p) => !p.is_bye);
  // Mesa 1: Brancas vencem por W.O.; mesa 2: Negras vencem.
  await c.pairings.update(null, { ...games[0], player_a_result: 1, player_b_result: 0, player_a_wo: false, player_b_wo: true, have_result: true }, true);
  await c.pairings.update(null, { ...games[1], player_a_result: 0, player_b_result: 1, player_a_wo: false, player_b_wo: false, have_result: true }, true);

  const tournament = (await c.tournaments.get(null, T)).tournament;
  const r = await c.tournaments.update(null, T, { ...tournament, bye_points: 0.5, forfeit_win_points: 0.5 });
  assert.equal(r.ok, 1, r.message);
  assert.match(r.info, /bye e W\.O\./);

  const after = (await c.pairings.listFromRound(null, g.data.uuid)).pairings;
  const bye = after.find((p) => p.is_bye);
  assert.equal(Number(bye.player_a_result), 0.5);
  const wo = after.find((p) => p.uuid === games[0].uuid);
  assert.equal(Number(wo.player_a_result), 0.5);
  const normal = after.find((p) => p.uuid === games[1].uuid);
  assert.equal(Number(normal.player_b_result), 1, 'vitória normal não muda');
  const standings = (await c.standings.listFromRoundNumber(null, T, 1)).standings;
  const points = (uuid) => standings.find((s) => s.player.uuid === uuid).points;
  assert.equal(points(bye.player_a_uuid), 0.5);
  assert.equal(points(wo.player_a_uuid), 0.5);

  // Tipo do torneio não muda depois de emparceirado.
  const t2 = (await c.tournaments.get(null, T)).tournament;
  const r2 = await c.tournaments.update(null, T, { ...t2, tournament_type: 'SCHURING' });
  assert.equal(r2.ok, 0);
});
