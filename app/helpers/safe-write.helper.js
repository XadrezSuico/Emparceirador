// Gravação segura de arquivos.
//
// Gravar direto por cima (fs.writeFile) apaga o arquivo e escreve de novo: se a
// energia cair no meio, o arquivo fica pela metade. Aqui o conteúdo vai primeiro
// para um arquivo temporário, é forçado para o disco (fsync) e só então substitui
// o arquivo antigo (rename). Assim o arquivo é sempre o antigo inteiro ou o novo
// inteiro. Gravações no mesmo caminho acontecem uma de cada vez, na ordem em que
// foram pedidas.
const fs = require('fs');

const queues = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// No Windows o rename pode falhar por um instante se outro programa (antivírus,
// OneDrive, Google Drive) estiver com o arquivo aberto: tenta de novo algumas vezes.
async function replace(tmp, file) {
  let last_error;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await fs.promises.rename(tmp, file);
      return;
    } catch (error) {
      last_error = error;
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) break;
      await sleep(100 * (attempt + 1));
    }
  }
  // Último recurso: copia o temporário por cima (não é atômico, mas o conteúdo
  // novo já está inteiro no temporário).
  try {
    await fs.promises.copyFile(tmp, file);
    await fs.promises.unlink(tmp).catch(() => {});
  } catch (error) {
    throw last_error || error;
  }
}

async function writeNow(file, data) {
  const tmp = file.concat('.tmp');
  const handle = await fs.promises.open(tmp, 'w');
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await replace(tmp, file);
}

function writeFileAtomic(file, data) {
  const previous = queues.get(file) || Promise.resolve();
  const next = previous.catch(() => {}).then(() => writeNow(file, data));
  queues.set(file, next);
  const cleanup = () => { if (queues.get(file) === next) queues.delete(file); };
  next.then(cleanup, cleanup);
  return next;
}

module.exports = { writeFileAtomic };
