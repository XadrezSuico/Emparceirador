const Sequelize = require('sequelize');
const database = require('../db/db');

const Tournaments = database.define('tournaments', {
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
  tournament_type: {
    type: Sequelize.STRING,
    allowNull: false
  },
  rounds_number: {
    type: Sequelize.INTEGER,
    allowNull: true
  },
  table_start_number: {
    type: Sequelize.INTEGER,
    defaultValue: 1,
    allowNull: true
  },

  ordering_sequence: {
    type: Sequelize.JSON,
    allowNull: true
  },
  tiebreaks: {
    type: Sequelize.JSON,
    allowNull: true
  },
  // Pontos da vitória por W.O. (regulamento do torneio). Coluna adicionada por
  // app/db/migrations.js em bancos antigos.
  forfeit_win_points: {
    type: Sequelize.FLOAT,
    defaultValue: 1,
    allowNull: false
  },
  // Pontos do bye do emparceiramento no suíço (FIDE C.04.1 art. 3: vitória,
  // salvo regulamento em contrário). Também adicionada por app/db/migrations.js.
  bye_points: {
    type: Sequelize.FLOAT,
    defaultValue: 1,
    allowNull: false
  },
  // Suíço: na última rodada, aceitar a exceção de cor da FIDE nas partidas com um
  // líder (C.04.3). Desligada, ninguém joga 3 vezes seguidas com a mesma cor nem
  // com diferença de cores acima de 2. Também adicionada por app/db/migrations.js.
  fide_color_exception: {
    type: Sequelize.BOOLEAN,
    defaultValue: false,
    allowNull: false
  },
  // Suíço: cor do nº 1 na 1ª rodada (FIDE C.04.3: definida antes do sorteio).
  // "WHITE", "BLACK" ou "RANDOM" (sorteada ao emparceirar a 1ª rodada e gravada
  // como WHITE/BLACK). Também adicionada por app/db/migrations.js.
  initial_color: {
    type: Sequelize.STRING,
    defaultValue: "WHITE",
    allowNull: false
  },
  // Bye pedido no suíço (ver helpers/requested-bye.helper.js). Torneios antigos
  // recebem 0 ponto sugerido, como era antes (app/db/migrations.js).
  requested_bye_points: {
    type: Sequelize.FLOAT,
    defaultValue: 0.5,
    allowNull: false
  },
  requested_bye_max: {
    type: Sequelize.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  requested_bye_last_rounds: {
    type: Sequelize.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  // Premiação (ver helpers/prize.helper.js): prêmios da classificação geral e
  // se um jogador pode receber mais de um prêmio ("ACCUMULATE") ou não
  // ("ONE_PRIZE": o da classificação geral tem prioridade).
  general_prizes: {
    type: Sequelize.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  prize_policy: {
    type: Sequelize.STRING,
    defaultValue: "ONE_PRIZE",
    allowNull: false
  },
  // Suíço acelerado (helpers/baku.helper.js): "NONE" ou "BAKU". O tamanho do
  // grupo de cima (GA) é gravado ao emparceirar a 1ª rodada.
  acceleration: {
    type: Sequelize.STRING,
    defaultValue: "NONE",
    allowNull: false
  },
  acceleration_ga_size: {
    type: Sequelize.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  // Número de rodadas previsto na 1ª rodada: define as rodadas aceleradas.
  acceleration_rounds: {
    type: Sequelize.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  // Todos-contra-todos em turno e returno (helpers/berger.helper.js).
  double_round_robin: {
    type: Sequelize.BOOLEAN,
    defaultValue: false,
    allowNull: false
  },
  // Mostrar os nomes como "Sobrenome, Nome" (helpers/name.helper.js); o nome
  // cadastrado não muda.
  names_surname_first: {
    type: Sequelize.BOOLEAN,
    defaultValue: false,
    allowNull: false
  }
})


module.exports = Tournaments;
