# bbpPairings (motor de emparceiramento suíço)

Executáveis oficiais do [bbpPairings](https://github.com/BieremaBoyzProgramming/bbpPairings),
de Jeremy Bierema (Bierema Boyz Programming), usados para emparceirar torneios suíços
pelo Sistema Holandês da FIDE (C.04.3, regras de 2025 em vigor desde 2026).

- Versão: **v6.0.0** (01/02/2026), baixada da página de releases do projeto.
- Licença: Apache-2.0 (`Apache-2.0.txt` e `LICENSE.txt` em cada pasta). O executável de
  Windows inclui o runtime do MinGW-w64, cujas licenças estão no `LICENSE.txt` dessa pasta.
- Uso: o programa gera um TRF temporário e chama `bbpPairings.exe --dutch entrada.trf -p saída.txt`
  (ver `app/helpers/bbp-pairings.helper.js`). Em sistemas sem executável aqui (macOS),
  o emparceiramento próprio é usado.

| Pasta | Arquivo de origem | SHA-256 do executável |
|---|---|---|
| `win32-x64` | `bbpPairings-v6.0.0-x86_64-pc-windows.zip` | `1c9ce6a8538559c10d8b953399b3c712bf2b780756af8af9881bec0769cca9ac` |
| `linux-x64` | `bbpPairings-v6.0.0-x86_64-pc-linux.tar.gz` | `81904eae52e5345e96344e4fd2ffd4f317497edf568dadff69b50e5844ad7c51` |

Para atualizar: baixe a nova versão da página de releases, substitua os arquivos das
duas pastas e rode os testes do backend (`cd app && npm test`).
