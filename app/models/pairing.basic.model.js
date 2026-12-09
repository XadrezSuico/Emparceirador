const Sequelize = require('sequelize');
const database = require('../db/db');

const Pairings = database.define('pairings', {
  id: {
    type: Sequelize.INTEGER,
    allowNull: true
  },
  uuid: {
    type: Sequelize.UUID,
    defaultValue: Sequelize.UUIDV4,
    primaryKey: true,
  },
  number: {
    type: Sequelize.INTEGER,
    allowNull: false
  },


  player_a_uuid: {
    type: Sequelize.UUID,
    allowNull: false
  },
  // Decimal: empate vale 0,5. Antes era INTEGER e só funcionava porque o
  // SQLite aceita 0,5 numa coluna INTEGER; bancos antigos continuam válidos.
  player_a_result: {
    type: Sequelize.FLOAT,
    allowNull: true
  },
  player_a_wo: {
    type: Sequelize.BOOLEAN,
    defaultValue: false,
    allowNull: true
  },

  player_b_uuid: {
    type: Sequelize.UUID,
    allowNull: true
  },
  // Decimal: empate vale 0,5. Antes era INTEGER e só funcionava porque o
  // SQLite aceita 0,5 numa coluna INTEGER; bancos antigos continuam válidos.
  player_b_result: {
    type: Sequelize.FLOAT,
    allowNull: true
  },
  player_b_wo: {
    type: Sequelize.BOOLEAN,
    defaultValue: false,
    allowNull: true
  },


  have_result: {
    type: Sequelize.BOOLEAN,
    defaultValue: false,
    allowNull: true
  },
  is_bye: {
    type: Sequelize.BOOLEAN,
    defaultValue: false,
    allowNull: true
  },
  // Tipo da rodada sem adversário: "PAB" (bye do emparceiramento) ou "ABSENT"
  // (jogador ausente, configurado em rounds_out). Nulo em dados antigos.
  // Usado nos desempates (FIDE C.07 art. 16). Adicionada por app/db/migrations.js.
  bye_type: {
    type: Sequelize.STRING,
    allowNull: true
  },
})

module.exports = Pairings;
