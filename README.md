# XadrezSuíço Emparceirador

> Este repositório continua o desenvolvimento do XadrezSuíço Emparceirador, criado por
> **João Paulo Polles** ([XadrezSuico/Emparceirador](https://github.com/XadrezSuico/Emparceirador)).
> A apresentação abaixo é do autor original; as seções de instalação e de regras de emparceiramento e desempate foram atualizadas.

Seja bem-vindo ao XadrezSuíço Emparceirador - o primeiro software open-source e gratuito emparceirador de Eventos/Torneios de Xadrez.

### O que é o XadrezSuíço
O projeto XadrezSuíço é um conjunto de soluções para facilitar o gerenciamento de eventos de Xadrez. Com o que é fornecido no projeto é possível gerenciar circuitos e eventos de Xadrez. Para saber melhor sobre o projeto, [acesse o site do projeto](http://xadrezsuico.github.io).

## O Emparceirador
O XadrezSuíço Emparceirador é um software de emparceiramento para uso em eventos de Xadrez, onde auxilia os árbitros ou professores a gerenciar o emparceiramento e classificação de eventos da modalidade.

O objetivo do projeto era permitir aos árbitros e professores que não possuem condição para adquirir o Swiss-Manager (software de gerenciamento homologado pela CBX (Confederação Brasileira de Xadrez) e FIDE (Federação Internacional de Xadrez)) possuam um software atual e legal (visto que muitos usam de forma ilegal o software Swiss Perfect 98, ou seja, sem licença adquirida) para gerenciamento de torneios de Xadrez.

Para conhecer um pouco melhor o software, você pode assistir os seguintes vídeos:
- Apresentação e Tutorial do Software: [https://www.youtube.com/watch?v=0kKUva1GTaA](https://www.youtube.com/watch?v=0kKUva1GTaA).
- Palestra de Lançamento durante o 19º Congresso Latino-americano de Software Livre e Tecnologias Abertas - A palestra começa no tempo de 5h17m56s, o link leva até este tempo: [https://youtu.be/IZBkEWjwDQE](https://youtu.be/IZBkEWjwDQE?t=19075).

### Desenvolvimento
O projeto foi desenvolvido em uma mescla de Web com Desktop, utilizando-se de Angular com Bootstrap para desenvolvimento da Interface Gráfica e da biblioteca Electron.js para empacotamento e também para funcionar como um "backend".

Para facilitar o início do projeto, foi utilizado um _boilerplate_ para início do desenvolvimento, o [maximegris/angular-electron](https://github.com/maximegris/angular-electron), onde já forneceu o angular e o electron já devidamente configurados para início do projeto.

### Como rodar a partir do código

**Requisitos:** [Node.js](https://nodejs.org) 22 (no mínimo 22.22.3, exigido pelo Angular 22; é a versão usada no CI e a indicada no arquivo `.nvmrc` para quem usa o `nvm`) e o Git. O programa roda no Windows 10 ou mais novo: o Electron deixou de suportar o Windows 7, 8 e 8.1.

O projeto tem **dois** `package.json`: o da raiz (interface em Angular e o Electron) e o da pasta `app/` (o "backend" que roda no processo principal do Electron: banco de dados, emparceiramento, relatórios). As duas instalações são necessárias:

    git clone https://github.com/XadrezSuico/Emparceirador.git
    cd Emparceirador
    npm install
    cd app
    npm install
    cd ..

> Rode o `npm install` de cada pasta **dentro** dela (ou `npm install --prefix app` a partir da raiz). Rodar `npm install --prefix app` já dentro de `app/` procura `app/app/package.json` e falha.

Para usar o programa em modo de desenvolvimento, a partir da pasta raiz:

    npm start

O comando sobe a interface em `http://localhost:4200` e abre a **janela do Electron**. Use o programa por essa janela: aberto direto no navegador, o endereço `localhost:4200` mostra a tela em branco, porque a interface depende do Electron para falar com o banco de dados.

Outros comandos:

| Comando | Descrição |
|---------|-----------|
| `npm start` | Interface com recarga automática + janela do Electron (desenvolvimento). |
| `npm run electron:local` | Compila a interface e abre o Electron com o código compilado. |
| `npm run electron:build` | Gera o instalador/executável para o sistema operacional atual (pasta `release/`). |
| `npm run lint` | Verifica o código da interface (ESLint). |
| `npm test` | Testes da interface (Karma, dentro do Electron). |
| `cd app && npm test` | Testes do backend: emparceiramento, desempates, transações etc. Ver [app/tests/README.md](app/tests/README.md). |
| `npm run e2e` | Compila a interface e roda os testes de ponta a ponta (Playwright) no programa de verdade: cria um evento, um torneio suíço com 5 jogadores, emparceira e lança 2 rodadas, confere byes, classificação, PDF e o arquivo exportado, e importa esse arquivo num perfil novo. Usa uma pasta de dados temporária. |

O banco de dados (`database.sqlite`) fica na pasta de dados do usuário do programa; no Windows, em `%APPDATA%\xadrezsuico-emparceirador\`. As colunas novas são criadas sozinhas na primeira abertura (`app/db/migrations.js`). Para testar sem mexer nos seus dados, abra o Electron com outra pasta de dados, por exemplo `npm run electron:local -- --user-data-dir=C:\temp\xadrez-teste`.

A interface roda isolada do Node (`contextIsolation`, `sandbox`). Ela fala com o processo principal só pelo `app/preload.ts`, que libera os canais do programa: `controller.*` para chamadas, `controllers.*` para avisos e `set-title` ([documentação do IPC do Electron](https://www.electronjs.org/docs/latest/tutorial/ipc)).

#### Ideia básica de funcionamento do software
O XadrezSuíço Emparceirador quando executado possui um banco de dados `sqlite` que é salvo dentro da pasta de dados do usuário do software. Neste banco de dados é onde fica armazenado os dados do software. 

O sistema possui um arquivo que é identificado com a extensão `.xadrezsuico-json`, porém, ele serve apenas para ter uma cópia do torneio salva. É como se fosse um arquivo de exportação que toda vez que ocorre uma Transação no Banco de Dados (INSERT, UPDATE ou DELETE) ele salva a estrutura do evento com todos os seus dados dentro deste arquivo. Os momentos que é executado essa exportação são gerenciados pelo próprio código através de eventos, onde sempre chega ao evento dentro do Controller do Evento onde efetua de fato a chamada da função que executa a exportação.

Com este mesmo arquivo é possível importar o evento para outra instância do XadrezSuíço Emparceirador e quando importado, o software registra que o arquivo de exportação é exatamente este para armazenar as alterações quando necessário.

O arquivo de exportação, além das infomações do evento ele possui um hash de conferência dos dados, onde ele consegue identificar se o arquivo teve algum tipo de alteração. O Hash é gerado em SHA1.

O sistema se baseia na ideia de eventos de xadrez, e não torneios como os outros softwares trabalham. Geralmente é necessário possuir um arquivo criado para cada torneio que é operado e quando necessita-se trabalhar com um evento com mais do que um torneio, é necessário possuir mais do que um torneio aberto para operação. Com isso a ideia é que em um evento possua de 1 a mais torneios, onde não necessite a abertura de mais do que um "arquivo" por vez.

#### Emparceiramento e desempates

- **Suíço:** no Windows e no Linux (64 bits) o emparceiramento é feito pelo [bbpPairings](https://github.com/BieremaBoyzProgramming/bbpPairings), motor homologado pela FIDE que implementa o **Sistema Holandês** (C.04.3, regras de 2025 em vigor desde 2026); o executável acompanha o programa em `app/vendor/bbpPairings` (licença Apache-2.0). No macOS, ou se o motor falhar, o programa usa o emparceiramento próprio (biblioteca [`tournament-pairings`](https://www.npmjs.com/package/tournament-pairings)), que não é o Sistema Holandês. Nos dois casos as regras obrigatórias são conferidas pelo programa (`app/helpers/swiss-rules.helper.js`) e uma rodada que as quebre nunca é gravada: dois jogadores não se enfrentam duas vezes; ninguém recebe o bye duas vezes (nem quem já venceu por W.O.); ninguém joga três vezes seguidas com a mesma cor e a diferença entre Brancas e Negras nunca passa de 2. O Sistema Holandês permite repetir a cor na última rodada nas partidas com um líder (quem tem mais da metade dos pontos possíveis), para que os líderes joguem entre si. Por padrão o programa não aceita essa exceção e, nesse caso, usa o emparceiramento próprio; ela pode ser ligada por torneio, na edição do torneio (“Última rodada: seguir a exceção de cor da FIDE para os líderes”). O número de rodadas é limitado pela quantidade de jogadores (n − 1 com número par, n com número ímpar; com 3 jogadores, no máximo 3 rodadas).
- **Bye:** vale os pontos configurados no torneio (padrão: 1 ponto, como prevê a FIDE C.04.1). Jogador ausente numa rodada recebe os pontos definidos na ausência.
- **W.O.:** a vitória por W.O. vale os pontos configurados no torneio (padrão: 1). Pela FIDE (C.04.2), W.O. não conta como partida jogada.
- **Schüring (todos contra todos):** segue as tabelas de Berger da FIDE (C.05, Anexo 1).
- **Desempates:** implementados conforme o regulamento de desempates da FIDE (C.07, versão de 2026), inclusive o tratamento das rodadas não jogadas (bye, W.O., ausência) no Buchholz e no Sonneborn-Berger: Buchholz (total e com cortes), Sonneborn-Berger, confronto direto, número de vitórias, partidas vencidas, partidas de Negras, vitórias de Negras, pontuação progressiva e média de rating dos adversários. O Sistema Arranz também está disponível, mas não faz parte do regulamento da FIDE. O confronto direto é uma versão simplificada do artigo 6 do C.07.

Há a ideia de implementar mais funcionalidades, dentre elas:
- Mais critérios de desempate;
- Possibilidade de permitir um resultado maior que um (para turno e returno, por exemplo);
- Possibilidade de emparceiramento de torneios por equipes;
- Dentre outras que irei atualizar por aqui de acordo com o que visualizar que necessitar ou das _issues_ criadas.

Se quiser trabalhar no desenvolvimento, fique a vontade, efetue um _fork_ e pode colocar a mão na massa. :)

Qualquer dúvida, pode contactar-me no telegram como [arroba]jppcel.

Para saber das novidades do XadrezSuíço Emparceirador, você pode entrar nos grupos:

- Telegram: [@XadrezSuicoEmparceirador](https://t.me/+z4yuiwIuSt9hNjlh)
- Whatsapp [https://chat.whatsapp.com/KJAKo2Bp09CGQC7xMq4RBN](https://chat.whatsapp.com/KJAKo2Bp09CGQC7xMq4RBN)
