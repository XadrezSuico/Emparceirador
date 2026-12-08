# Testes do backend

Testes dos controllers do processo principal (cadastro de jogadores, emparceiramento
suíço e Schüring, classificação, desempates e tratamento de erros do IPC).

Eles usam os controllers e models reais com um banco SQLite **em memória**; apenas o
Electron é simulado (`tests/helpers/setup.js`). Não precisam de interface gráfica e
não tocam no banco do usuário.

## Como rodar

```bash
cd app
npm ci
npm test
```

Usa o executor nativo do Node (`node --test`, Node 18 ou superior), sem dependências
extras.

Para rodar num arquivo SQLite, como no programa (lá as transações usam uma conexão
própria), aponte `XZ_TEST_DB` para um arquivo temporário que ainda não exista:

```bash
XZ_TEST_DB=/tmp/xz-teste.sqlite node --test tests/transaction.test.js
``` O CI roda esses testes a cada push/PR na `master`
(`.github/workflows/backend-tests.yml`).

> **Atenção:** `npm ci` dentro de `app/` compila o `sqlite3` para o Node do sistema.
> Antes de voltar a rodar o aplicativo com o Electron, recompile as dependências
> nativas para o Electron, por exemplo com `npx electron-builder install-app-deps`.

## Observação sobre o emparceiramento suíço

A biblioteca `tournament-pairings` embaralha os jogadores antes de emparceirar, então
os emparceiramentos variam entre execuções. Os testes verificam propriedades que devem
valer sempre (ninguém joga duas vezes na rodada, sem revanches, classificação
consistente), não emparceiramentos específicos.
