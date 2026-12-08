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
  return applied;
}

module.exports = { runMigrations, MIGRATIONS };
