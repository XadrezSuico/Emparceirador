import { Injectable } from '@angular/core';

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

  constructor() {
    if (this.isElectron) {
      this.ipcRenderer = window.xzElectron;
    }
  }

  get isElectron(): boolean {
    return !!(window && window.xzElectron);
  }
}
