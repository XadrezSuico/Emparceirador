const Sequelize = require('sequelize');
const database = require('../db/db');

const Categories = database.define('categories', {
  id: {
    type: Sequelize.INTEGER,
    allowNull: true
  },
  uuid: {
    type: Sequelize.UUID,
    defaultValue: Sequelize.UUIDV4,
    primaryKey: true,
  },
  name: {
    type: Sequelize.STRING,
    allowNull: false
  },
  abbr: {
    type: Sequelize.STRING,
    allowNull: true
  },
  // Quantidade de prêmios da categoria (ver helpers/prize.helper.js).
  // Adicionada por app/db/migrations.js em bancos antigos.
  prizes: {
    type: Sequelize.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
})

module.exports = Categories;
