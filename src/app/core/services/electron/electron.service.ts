import { Injectable, NgZone } from '@angular/core';

// O que o preload (app/preload.ts) expõe à interface. A interface roda isolada:
// sem Node e sem acesso direto ao Electron.
export interface ElectronBridge {
  invoke(channel: string, ...args: any[]): Promise<any>;
  send(channel: string, ...args: any[]): void;
  // O primeiro argumento recebido pela função é sempre null (no lugar do evento).
  on(channel: string, listener: (event: null, ...args: any[]) => void): () => void;
}

declare global {
  interface Window {
    xzElectron?: ElectronBridge;
  }
}

@Injectable({
  providedIn: 'root'
})
export class ElectronService {
  // Mantém o nome "ipcRenderer" usado nos componentes: invoke, send e on.
  ipcRenderer: ElectronBridge;

  constructor(private zone: NgZone) {
    const bridge = window.xzElectron;
    if (bridge) {
      this.ipcRenderer = {
        invoke: (channel, ...args) => bridge.invoke(channel, ...args),
        send: (channel, ...args) => bridge.send(channel, ...args),
        // Os avisos do processo principal chegam pelo preload, fora da zona do
        // Angular: sem o zone.run a tela só se atualizaria na próxima interação.
        on: (channel, listener) => bridge.on(channel, (...args) => this.zone.run(() => listener(null, ...args.slice(1)))),
      };
    }
  }

  get isElectron(): boolean {
    return !!(window && window.xzElectron);
  }
}
