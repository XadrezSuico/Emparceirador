const Sequelize = require('sequelize');
const { app } = require('electron')
const sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: app.getPath('userData').concat('/database.sqlite'),

    logging:false,

    // As transações (db/transaction.js) usam uma conexão própria. Se outra
    // consulta encontrar o banco ocupado durante o commit, ela tenta de novo
    // em vez de falhar na hora.
    retry: {
        max: 10,
        match: [/SQLITE_BUSY/],
    },
})

module.exports = sequelize;
