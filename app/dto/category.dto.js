// Quantidade de prêmios: inteiro >= 0.
function prizesCount(value) {
  const n = Math.floor(Number(value));
  return (Number.isFinite(n) && n > 0) ? n : 0;
}
module.exports.prizesCount = prizesCount;

module.exports.convertToExport = async (category) => {
  return {
    uuid: category.uuid,
    name: category.name,
    abbr: category.abbr,
    prizes: prizesCount(category.prizes),
  }
}

module.exports.convertToExportList = async (categories) => {
  let categories_export = [];
  let i = 0;
  for (let category of categories) {
    categories_export[i++] = await this.convertToExport(category);
  }

  return categories_export;
}
