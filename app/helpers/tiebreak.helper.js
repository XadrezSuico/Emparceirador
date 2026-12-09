module.exports.tiebreaks = () => {
  return [
    {
      id: "XZT_001",
      name: "Confronto Direto",
      description: "Entre os empatados (mesmos pontos e mesmos critérios anteriores), vale o resultado das partidas entre eles. " +
                   "Se todos se enfrentaram, fica à frente quem fez mais pontos nesses confrontos; se nem todos se enfrentaram, " +
                   "fica à frente só quem não pode mais ser alcançado. W.O. não conta no suíço. Critério da FIDE (DE, art. 6). " +
                   "O valor exibido são os pontos nos confrontos entre os empatados.",
      is_swiss: true,
      is_schuring: true,
    },
    {
      id: "XZT_002",
      name: "Buchholz Totais",
      description: "Este critério soma todos os pontos dos adversários que este jogou. Ele utiliza o conceito que, os enxadristas que jogaram contra oponentes mais fortes (que conseguiram mais pontos) devem levar vantagem dos que jogaram com oponentes com menor pontuação.",
      is_swiss: true,
      is_schuring: false,
    },
    {
      id: "XZT_003",
      name: "Buchholz com corte do melhor resultado",
      description: "Utiliza do mesmo critério do Buchholz Totais, porém, desconsidera a maior pontuação do critério para a soma.",
      is_swiss: true,
      is_schuring: false,
    },
    {
      id: "XZT_004",
      name: "Buchholz com corte do pior resultado",
      description: "Utiliza do mesmo critério do Buchholz Totais, porém, desconsidera a pior pontuação do critério para a soma.",
      is_swiss: true,
      is_schuring: false,
    },
    {
      id: "XZT_005",
      name: "Buchholz com corte do melhor e do pior resultado",
      description: "Utiliza do mesmo critério do Buchholz Totais, porém, desconsidera a melhor e a pior pontuação do critério para a soma.",
      is_swiss: true,
      is_schuring: false,
    },
    {
      id: "XZT_006",
      name: "Sonneborn-Berger",
      description: "Este critério efetua a soma da pontuação dos adversários de acordo com o resultado obtido pelo enxadrista na partida. " +
                   "Caso o enxadrista tenha ganho a partida, ele soma todos os pontos do seu adversário, caso houve empate, soma-se apenas a metade e " +
                   "caso perca a partida, não recebe pontuação nenhuma do adversário em questão.",
      is_swiss: true,
      is_schuring: true,
    },
    {
      id: "XZT_007",
      name: "Sistema Arranz",
      description: "Este critério gera uma nova pontuação para o enxadrista, tendo uma diferença apenas nos empates. Caso vença a partida recebe 1 ponto, " +
                   "caso perca recebe 0 ponto, porém, caso empate de Brancas, recebe 0.4 ponto e caso empate de Negras recebe 0.6 ponto. O critério utiliza o " +
                   "fato de estatisticamente as Brancas estão em vantagem por começar a jogar por primeiro, e considera então que caso empate, as negras " +
                   "tiveram mais trabalho para tal.",
      is_swiss: true,
      is_schuring: true,
    },
    // Critérios da FIDE (Tie-Break Regulations, C.07).
    {
      id: "XZT_008",
      name: "Número de vitórias",
      description: "Quantidade de rodadas em que o enxadrista obteve os pontos de uma vitória, jogando ou não " +
                   "(vitórias por W.O. e bye de ponto inteiro contam). Critério da FIDE (WIN).",
      is_swiss: true,
      is_schuring: true,
    },
    {
      id: "XZT_009",
      name: "Número de partidas vencidas",
      description: "Quantidade de partidas vencidas no tabuleiro; vitórias por W.O. e byes não contam. Critério da FIDE (WON).",
      is_swiss: true,
      is_schuring: true,
    },
    {
      id: "XZT_010",
      name: "Número de partidas jogadas de Negras",
      description: "Quantidade de partidas jogadas de Negras no tabuleiro (W.O. não conta). Quem jogou mais vezes de Negras fica na frente. Critério da FIDE (BPG).",
      is_swiss: true,
      is_schuring: true,
    },
    {
      id: "XZT_011",
      name: "Número de vitórias de Negras",
      description: "Quantidade de partidas vencidas de Negras no tabuleiro (W.O. não conta). Critério da FIDE (BWG).",
      is_swiss: true,
      is_schuring: true,
    },
    {
      id: "XZT_012",
      name: "Pontuação progressiva",
      description: "Soma das pontuações acumuladas ao fim de cada rodada: favorece quem pontuou mais cedo. " +
                   "Ex.: vitória, vitória, derrota = 1 + 2 + 2 = 5; derrota, vitória, vitória = 0 + 1 + 2 = 3. Critério da FIDE (PS).",
      is_swiss: true,
      is_schuring: false,
    },
    {
      id: "XZT_013",
      name: "Média de rating dos adversários",
      description: "Média do rating dos adversários enfrentados no tabuleiro, arredondada para o inteiro mais próximo. " +
                   "Usa o rating FIDE; se o adversário não tiver, o Nacional, depois o XadrezSuíço e por último o Interno. " +
                   "Adversários sem nenhum rating, W.O. e byes não entram na média. Critério da FIDE (ARO).",
      is_swiss: true,
      is_schuring: false,
    },
  ]
}

module.exports.defaultTiebreakObject = () => {
  return {
    order: 0,
    id: "",
    value: "",
    value_order: 0.0
  }
}
