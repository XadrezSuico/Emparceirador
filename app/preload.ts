// Ponte entre a interface (Angular) e o processo principal.
//
// As janelas rodam isoladas (contextIsolation, sandbox, sem nodeIntegration): a
// interface não acessa o Node nem o Electron. O que ela pode fazer é só o que
// está aqui, e apenas nos canais do programa:
// - invoke("controller.*", ...)  chama um controller do processo principal;
// - send("set-title", título)    muda o título da janela;
// - on("controllers.*", função)  recebe avisos do processo principal.
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE_PREFIX = 'controller.';
const EVENT_PREFIX = 'controllers.';
const SEND_CHANNELS = ['set-title'];

function checkChannel(ok: boolean, channel: unknown): void {
  if (!ok) throw new Error('Canal IPC não permitido: '.concat(String(channel)));
}

contextBridge.exposeInMainWorld('xzElectron', {
  invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    checkChannel(typeof channel === 'string' && channel.startsWith(INVOKE_PREFIX), channel);
    return ipcRenderer.invoke(channel, ...args);
  },
  send(channel: string, ...args: unknown[]): void {
    checkChannel(SEND_CHANNELS.includes(channel), channel);
    ipcRenderer.send(channel, ...args);
  },
  // O primeiro argumento da função é sempre null (no lugar do evento do Electron,
  // que não pode passar pela ponte); os dados vêm a seguir, como antes.
  on(channel: string, listener: (...args: unknown[]) => void): () => void {
    checkChannel(typeof channel === 'string' && channel.startsWith(EVENT_PREFIX), channel);
    const wrapped = (_event: unknown, ...args: unknown[]) => listener(null, ...args);
    ipcRenderer.on(channel, wrapped);
    return () => { ipcRenderer.removeListener(channel, wrapped); };
  },
});
