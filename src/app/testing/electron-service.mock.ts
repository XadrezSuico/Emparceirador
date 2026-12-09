import { ElectronService } from '../core/services/electron/electron.service';

// ElectronService falso para os testes de componentes. No Karma não existe o
// processo principal do Electron: o ipcRenderer.invoke de verdade rejeita a
// promessa ("No handler registered") depois que os testes terminam e o Karma
// encerra com ERROR/DISCONNECTED. Aqui toda chamada responde "não encontrado".
export const electronServiceMock = {
  isElectron: false,
  ipcRenderer: {
    invoke: () => Promise.resolve({ ok: 0, error: 1, message: 'Teste sem o processo principal do Electron.' }),
    on: () => undefined,
    send: () => undefined,
    removeAllListeners: () => undefined,
  },
};

export const ELECTRON_SERVICE_MOCK_PROVIDER = { provide: ElectronService, useValue: electronServiceMock };
