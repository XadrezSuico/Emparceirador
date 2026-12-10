const database = require('../db/db');
const Categories = require('../models/category.model');
const Players = require('../models/player.model');
const { ipcMain } = require('electron');
const { afterCommit } = require('../db/transaction');

const { uuid } = require('uuidv4');
const CategoryDTO = require('../dto/category.dto');

const dateHelper = require("../helpers/date.helper");

module.exports.setEvents = (ipcMain) => {
  database.sync();

  ipcMain.handle('controller.categories.listAll', listAll)
  ipcMain.handle('controller.categories.listFromTournament', listFromTournament)
  ipcMain.handle('controller.categories.create', create)
  ipcMain.handle('controller.categories.get', get)
  ipcMain.handle('controller.categories.update', update)
  ipcMain.handle('controller.categories.remove', remove)
  ipcMain.handle('controller.categories.ensureDefault', ensureDefaultCategory)

  ipcMain.addListener("controller.categories.need_export", need_export);
}

module.exports.create = create;
module.exports.import = Import;
module.exports.listAll = listAll;
module.exports.listFromTournament = listFromTournament;
module.exports.get = get;
module.exports.update = update;
module.exports.remove = remove;
module.exports.ensureDefaultCategory = ensureDefaultCategory;

const DEFAULT_CATEGORY = { name: "Absoluto", abbr: "ABS" };

// Todo torneio precisa de ao menos uma categoria (ela é obrigatória para o
// jogador). Cria a categoria "Absoluto" quando o torneio ainda não tem nenhuma,
// inclusive em torneios antigos.
async function ensureDefaultCategory(e, tournament_uuid) {
  try {
    let count = await Categories.count({ where: { tournamentUuid: tournament_uuid } });
    if (count === 0) {
      let created = await create(null, tournament_uuid, DEFAULT_CATEGORY);
      if (!created || created.ok !== 1) {
        return { ok: 0, error: 1, message: "Não foi possível criar a categoria padrão \"Absoluto\"." };
      }
      return { ok: 1, error: 0, created: true };
    }
    return { ok: 1, error: 0, created: false };
  } catch (error) {
    console.error(error);
    return { ok: 0, error: 1, message: "Não foi possível verificar as categorias do torneio." };
  }
}

async function need_export(category_uuid){
  // Dentro de uma transação, exporta só depois do commit (ver db/transaction.js).
  if (afterCommit("category:".concat(category_uuid), () => need_export(category_uuid))) return;
  let category_request = await get(null,category_uuid);
  if (category_request.ok === 1) {
    ipcMain.emit("controller.tournaments.need_export", category_request.category.tournament_uuid);
  }
}

async function create(event, tournament_uuid, category, is_import = false){
  if (!category || !category.name || !String(category.name).trim()) {
    return { ok: 0, error: 1, message: "Informe o nome da categoria." };
  }
  try {
      let resultadoCreate = await Categories.create({
        name: category.name,
        abbr: category.abbr,
        prizes: CategoryDTO.prizesCount(category.prizes),

        tournamentUuid: tournament_uuid,
      })

      need_export(resultadoCreate.uuid);
      return {ok:1,error:0,data:{uuid:resultadoCreate.uuid}};
    } catch (error) {
        console.error(error);
    }
}

async function Import(event, tournament_uuid, category) {
  try {
    let resultadoCreate = await Categories.create({
      uuid: (category.uuid) ? category.uuid : uuid(),
      name: category.name,
      abbr: category.abbr,
      prizes: CategoryDTO.prizesCount(category.prizes),

      tournamentUuid: tournament_uuid,
    })

    return { ok: 1, error: 0, data: { uuid: resultadoCreate.uuid } };
  } catch (error) {
    console.error(error);
  }
}

async function listAll() {
  try {
    let categories = await Categories.findAll();
    let categories_return = [];
    let i = 0;
    for(let category of categories){
      let category_return = {
        uuid: category.uuid,
        name: category.name,
        abbr: category.abbr,
        prizes: CategoryDTO.prizesCount(category.prizes),

        tournament_uuid: category.tournamentUuid,
      };

      categories_return[i++] = category_return;
    }
    return {ok:1,error:0,categories:categories_return};
  } catch (error) {
      console.error(error);
  }
}

async function listFromTournament(event,tournament_uuid) {
  try {
    let categories = await Categories.findAll({
      where: {
        tournamentUuid: tournament_uuid
      }
    });
    let categories_return = [];
    let i = 0;
    for(let category of categories){
      let category_return = {
        uuid: category.uuid,
        name: category.name,
        abbr: category.abbr,
        prizes: CategoryDTO.prizesCount(category.prizes),

        tournament_uuid: category.tournamentUuid,
      };

      categories_return[i++] = category_return;
    }
    return {ok:1,error:0,categories:categories_return};
  } catch (error) {
      console.error(error);
  }
}


async function get(e,uuid) {
  try {
    let category = await Categories.findByPk(uuid);

    if (category) {
      let category_return = {
        uuid: category.uuid,
        name: category.name,
        abbr: category.abbr,
        prizes: CategoryDTO.prizesCount(category.prizes),

        tournament_uuid: category.tournamentUuid,
      };

      return { ok: 1, error: 0, category: category_return };
    }
    return { ok: 0, error: 1, message: "Categoria não encontrada" }
  } catch (error) {
      console.error(error);
  }
}

async function update(e,category){
  if (!category || !category.name || !String(category.name).trim()) {
    return { ok: 0, error: 1, message: "Informe o nome da categoria." };
  }
  try {
      let resultado = await Categories.update({
        name: category.name,
        abbr: category.abbr,
        prizes: CategoryDTO.prizesCount(category.prizes),
      },{
        where:{
          uuid:category.uuid
        }
      })
      need_export(category.uuid);
      return {ok:1,error:0};
    } catch (error) {
        console.error(error);
    }

}
async function remove(e, uuid, is_delete_event = false) {
  try {
    let category = await Categories.findByPk(uuid);

    if(category){
      // A categoria é obrigatória para o jogador: apagar uma categoria em uso
      // deixaria jogadores sem categoria (o banco zera a referência).
      if (!is_delete_event) {
        // Todo jogador precisa de categoria: sem nenhuma, não dá para inscrever.
        let categories_count = await Categories.count({ where: { tournamentUuid: category.tournamentUuid } });
        if (categories_count <= 1) {
          return { ok: 0, error: 1, message: "Não é possível apagar a única categoria do torneio: todo jogador precisa de uma categoria. Para mudar o nome, edite a categoria." };
        }
        let players_count = await Players.count({ where: { categoryUuid: uuid } });
        if (players_count > 0) {
          return {
            ok: 0,
            error: 1,
            message: "Não é possível apagar a categoria \"".concat(category.name).concat("\": ")
              .concat(String(players_count)).concat((players_count === 1) ? " jogador está" : " jogadores estão")
              .concat(" nela. Mude a categoria desses jogadores antes de apagá-la.")
          };
        }
      }
      await Categories.destroy({
        where: {
          uuid: uuid
        }
      });
      if (!is_delete_event) ipcMain.emit("controller.tournaments.need_export", category.tournamentUuid);
      return {ok:1,error:0};
    }else{
      return {ok:0,error:1,message:"Categoria não encontrada"};
    }

  } catch (error) {
      console.error(error);
  }
}
