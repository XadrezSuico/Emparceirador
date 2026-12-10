// Envolve o ipcMain para que nenhum handler devolva exceção ou `undefined` ao front.
//
// Antes, quando um controller lançava exceção, o ipcRenderer.invoke rejeitava e a
// tela ficava carregando para sempre; quando o controller só fazia console.log no
// catch, devolvia `undefined` e o front quebrava em `retorno.ok`.
// Agora o front sempre recebe um objeto { ok, error, message }.

const UNEXPECTED_MESSAGE = "Erro inesperado. Tente novamente; se o problema continuar, verifique o log da aplicação.";

function errorResult(channel, error) {
  console.error("[IPC] Erro em ".concat(channel).concat(":"));
  console.error(error);
  return {
    ok: 0,
    error: 1,
    message: (error && error.message) ? UNEXPECTED_MESSAGE.concat(" (").concat(error.message).concat(")") : UNEXPECTED_MESSAGE,
  };
}

function safeHandler(channel, handler, allow_empty = false) {
  return async (...args) => {
    try {
      const result = await handler(...args);
      if ((result === undefined || result === null) && !allow_empty) {
        // Os controllers só retornam undefined quando caem num catch que apenas loga.
        console.warn("[IPC] ".concat(channel).concat(" retornou vazio."));
        return { ok: 0, error: 1, message: UNEXPECTED_MESSAGE };
      }
      return result;
    } catch (error) {
      return errorResult(channel, error);
    }
  };
}

module.exports.safeHandler = safeHandler;

// allow_empty_prefixes: canais que podem retornar vazio no sucesso (ex.: diálogos
// de arquivo, cujo resultado o front ignora).
module.exports.wrapIpcMain = (ipcMain, allow_empty_prefixes = []) => {
  const allowEmpty = (channel) => allow_empty_prefixes.some((prefix) => channel.startsWith(prefix));
  return {
    handle: (channel, handler) => ipcMain.handle(channel, safeHandler(channel, handler, allowEmpty(channel))),
    on: (...args) => ipcMain.on(...args),
    once: (...args) => ipcMain.once(...args),
    addListener: (...args) => ipcMain.addListener(...args),
    removeListener: (...args) => ipcMain.removeListener(...args),
    removeHandler: (...args) => ipcMain.removeHandler(...args),
    emit: (...args) => ipcMain.emit(...args),
  };
};
