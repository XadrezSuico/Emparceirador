// Migrações do banco.
//
// O sequelize.sync() só cria tabelas que não existem: ele NÃO adiciona colunas
// novas em bancos de quem já usa o programa. Sem isto, qualquer coluna nova
// causaria "no such column" em todas as consultas daquela tabela.
//
// Para adicionar uma coluna: inclua-a no model e acrescente uma entrada aqui.
// As migrações rodam na inicialização, antes de qualquer consulta, e são
// idempotentes (só adicionam o que falta).
const Sequelize = require('sequelize');

const MIGRATIONS = [
  {
    // Pontos da vitória por W.O. (depende do regulamento do torneio).
    table: 'tournaments',
    column: 'forfeit_win_points',
    definition: { type: Sequelize.FLOAT, allowNull: false, defaultValue: 1 },
  },
  {
    // Pontos do bye do emparceiramento no suíço (FIDE C.04.1 art. 3).
    table: 'tournaments',
    column: 'bye_points',
    definition: { type: Sequelize.FLOAT, allowNull: false, defaultValue: 1 },
  },
  {
    // Exceção de cor da FIDE na última rodada (opcional; desligada por padrão).
    table: 'tournaments',
    column: 'fide_color_exception',
    definition: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
  },
  {
    // Cor do nº 1 na 1ª rodada do suíço: WHITE, BLACK ou RANDOM (sorteio).
    table: 'tournaments',
    column: 'initial_color',
    definition: { type: Sequelize.STRING, allowNull: false, defaultValue: 'WHITE' },
  },
  // Bye pedido: torneios antigos sugerem 0 ponto, como antes.
  { table: 'tournaments', column: 'requested_bye_points', definition: { type: Sequelize.FLOAT, allowNull: false, defaultValue: 0 } },
  { table: 'tournaments', column: 'requested_bye_max', definition: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 } },
  { table: 'tournaments', column: 'requested_bye_last_rounds', definition: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 } },
  // Premiação.
  { table: 'tournaments', column: 'general_prizes', definition: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 } },
  { table: 'tournaments', column: 'prize_policy', definition: { type: Sequelize.STRING, allowNull: false, defaultValue: 'ONE_PRIZE' } },
  // Suíço acelerado (Baku) e todos-contra-todos em turno e returno.
  { table: 'tournaments', column: 'acceleration', definition: { type: Sequelize.STRING, allowNull: false, defaultValue: 'NONE' } },
  { table: 'tournaments', column: 'acceleration_ga_size', definition: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 } },
  { table: 'tournaments', column: 'acceleration_rounds', definition: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 } },
  { table: 'tournaments', column: 'double_round_robin', definition: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false } },
  // Mostrar os nomes como "Sobrenome, Nome" (helpers/name.helper.js).
  { table: 'tournaments', column: 'names_surname_first', definition: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false } },
  { table: 'categories', column: 'prizes', definition: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 } },
  { table: 'players', column: 'title', definition: { type: Sequelize.STRING, allowNull: true } },
  { table: 'players', column: 'federation', definition: { type: Sequelize.STRING, allowNull: true } },
  { table: 'players', column: 'sex', definition: { type: Sequelize.STRING, allowNull: true } },
  {
    // Tipo da rodada sem adversário: "PAB" (bye do emparceiramento) ou "ABSENT"
    // (ausência). Nulo nos emparceiramentos antigos.
    table: 'pairings',
    column: 'bye_type',
    definition: { type: Sequelize.STRING, allowNull: true },
  },
];

async function runMigrations(database) {
  await database.sync();
  const queryInterface = database.getQueryInterface();
  const applied = [];
  for (const migration of MIGRATIONS) {
    const columns = await queryInterface.describeTable(migration.table);
    if (!columns[migration.column]) {
      await queryInterface.addColumn(migration.table, migration.column, migration.definition);
      applied.push(migration.table.concat('.').concat(migration.column));
    }
  }
  applied.push(...await cleanTextRatings(database));
  return applied;
}

// Rating apagado na tela era gravado como texto vazio (''). O SQLite ordena
// texto acima de qualquer número, e esse jogador virava o nº 1 na ordenação por
// rating. Texto num campo de rating (INTEGER) nunca é um rating válido: vira
// "sem rating". Idempotente; só aparece na lista se algum valor mudou.
const RATING_COLUMNS = ['fide_rating', 'nat_rating', 'xz_rating', 'int_rating'];

async function cleanTextRatings(database) {
  const cleaned = [];
  const columns = await database.getQueryInterface().describeTable('players');
  for (const column of RATING_COLUMNS) {
    if (!columns[column]) continue;
    const [rows] = await database.query("SELECT COUNT(*) AS n FROM players WHERE typeof(".concat(column).concat(") = 'text'"));
    if (rows && rows[0] && Number(rows[0].n) > 0) {
      await database.query("UPDATE players SET ".concat(column).concat(" = NULL WHERE typeof(").concat(column).concat(") = 'text'"));
      cleaned.push('players.'.concat(column).concat(' (texto -> sem rating)'));
    }
  }
  return cleaned;
}

module.exports = { runMigrations, MIGRATIONS, cleanTextRatings };
