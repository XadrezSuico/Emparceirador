// Regras obrigatórias do emparceiramento suíço, conferidas aqui qualquer que
// seja o motor de emparceiramento usado (FIDE C.04.1 e C.04.3, critérios
// absolutos):
//
// - dois jogadores não se enfrentam mais de uma vez;
// - ninguém recebe o bye do emparceiramento mais de uma vez (nem quem já
//   marcou uma vitória sem jogar, por W.O.);
// - ninguém joga três vezes seguidas com a mesma cor;
// - a diferença entre partidas de Brancas e de Negras nunca passa de 2.
//
// Os jogadores aqui têm o formato { id, score, rank, receivedBye, avoid, colors },
// onde avoid são os ids dos adversários já enfrentados e colors o histórico
// de cores ('w'/'b') das partidas jogadas (W.O. não entra).

function colorDiff(colors) {
  return (colors || []).reduce((sum, color) => sum + (color === 'w' ? 1 : (color === 'b' ? -1 : 0)), 0);
}

// Cor obrigatória na próxima partida: 'w', 'b' ou null (sem obrigação).
function absoluteColor(colors) {
  const diff = colorDiff(colors);
  const last_two = (colors || []).slice(-2).join('');
  if (diff >= 2 || last_two === 'ww') return 'b';
  if (diff <= -2 || last_two === 'bb') return 'w';
  return null;
}

// A cor é permitida se não forma três iguais seguidas nem diferença acima de 2.
function colorAllowed(colors, color) {
  const next = [...(colors || []), color];
  const last_three = next.slice(-3).join('');
  if (last_three === 'www' || last_three === 'bbb') return false;
  return Math.abs(colorDiff(next)) <= 2;
}

// Os dois podem se enfrentar: nunca jogaram entre si e não precisam da mesma cor.
function canMeet(a, b) {
  if ((a.avoid || []).includes(b.id) || (b.avoid || []).includes(a.id)) return false;
  const color_a = absoluteColor(a.colors);
  return !(color_a && color_a === absoluteColor(b.colors));
}

// Decide quem joga de Brancas. Devolve [brancas, negras].
// 1) cor obrigatória; 2) quem jogou menos de Brancas; 3) alterna em relação
// à última partida; 4) empate: o de mais pontos (depois o de melhor ranking)
// fica de Brancas.
function assignColors(a, b) {
  const color_a = absoluteColor(a.colors);
  const color_b = absoluteColor(b.colors);
  if (color_a === 'w' || color_b === 'b') return [a, b];
  if (color_a === 'b' || color_b === 'w') return [b, a];

  const diff_a = colorDiff(a.colors);
  const diff_b = colorDiff(b.colors);
  if (diff_a !== diff_b) return (diff_a < diff_b) ? [a, b] : [b, a];

  const last_a = (a.colors || []).slice(-1)[0];
  const last_b = (b.colors || []).slice(-1)[0];
  if (last_a !== last_b) {
    if (last_a === 'b' || last_b === 'w') return [a, b];
    if (last_b === 'b' || last_a === 'w') return [b, a];
  }

  const a_first = (a.score > b.score) || (a.score === b.score && (a.rank || 0) <= (b.rank || 0));
  return a_first ? [a, b] : [b, a];
}

// Confere uma rodada pronta. pairs: [[id_brancas, id_negras], ...]; bye: id ou null.
// Devolve null se a rodada respeita as regras, ou a descrição do problema.
// options.colorExempt: líderes da última rodada (ver colorExemptIds); nas partidas
// em que um deles joga, a regra de cor não é conferida.
function checkRound(players, pairs, bye, options = {}) {
  const color_exempt = options.colorExempt || new Set();
  const by_id = new Map(players.map(p => [p.id, p]));
  const seen = new Set();
  const take = (id) => {
    if (!by_id.has(id)) return 'jogador desconhecido no emparceiramento';
    if (seen.has(id)) return 'jogador emparceirado duas vezes na mesma rodada';
    seen.add(id);
    return null;
  };

  for (const [white_id, black_id] of pairs) {
    const problem = take(white_id) || take(black_id);
    if (problem) return problem;
    const white = by_id.get(white_id);
    const black = by_id.get(black_id);
    if ((white.avoid || []).includes(black_id) || (black.avoid || []).includes(white_id)) {
      return 'revanche: os dois jogadores já se enfrentaram';
    }
    const exempt = color_exempt.has(white_id) || color_exempt.has(black_id);
    if (!exempt && !colorAllowed(white.colors, 'w')) return 'cor: um jogador jogaria de Brancas pela 3ª vez seguida ou com diferença de cores acima de 2';
    if (!exempt && !colorAllowed(black.colors, 'b')) return 'cor: um jogador jogaria de Negras pela 3ª vez seguida ou com diferença de cores acima de 2';
  }

  if (bye !== null && bye !== undefined) {
    const problem = take(bye);
    if (problem) return problem;
    if (by_id.get(bye).receivedBye) return 'bye: o jogador já recebeu bye (ou vitória por W.O.)';
  }
  if (seen.size !== players.length) return 'jogador sem emparceiramento';
  if ((players.length % 2 === 1) !== (bye !== null && bye !== undefined)) return 'quantidade de byes errada';
  return null;
}

// Exceção de cor da FIDE (C.04.3, A.7 e C.3): na última rodada, a regra de cor
// só é absoluta entre dois jogadores que não são líderes ("topscorers", com mais
// de 50% dos pontos possíveis até ali). Numa partida com um líder, um dos dois
// pode repetir a cor, para que os líderes joguem entre si. Só vale se o torneio
// ligou a opção; devolve os ids dos líderes (vazio fora desse caso).
function colorExemptIds(players, round_number, rounds_number, enabled) {
  if (!enabled || Number(round_number) !== Number(rounds_number)) return new Set();
  const max_score = Number(round_number) - 1;
  return new Set(players.filter(p => Number(p.score) > max_score / 2).map(p => p.id));
}

// Máximo de rodadas de um suíço com n jogadores: cada um enfrenta cada
// adversário uma única vez e recebe no máximo um bye. Com n par, n - 1 rodadas;
// com n ímpar, n rodadas (cada jogador fica de bye uma vez).
function maxSwissRounds(players_count) {
  if (players_count < 2) return 0;
  return (players_count % 2 === 0) ? players_count - 1 : players_count;
}

// Mensagem explicando por que o número de rodadas não cabe, ou null.
function roundsNumberProblem(rounds_number, players_count) {
  const max = maxSwissRounds(players_count);
  if (Number(rounds_number) <= max) return null;
  return "Com ".concat(String(players_count)).concat(" jogadores, o suíço comporta no máximo ").concat(String(max))
    .concat(max === 1 ? " rodada" : " rodadas")
    .concat(" (cada jogador enfrenta cada adversário uma única vez e recebe no máximo um bye), mas o torneio está configurado com ")
    .concat(String(rounds_number)).concat(" rodadas. Edite o torneio e reduza o número de rodadas, cadastre mais jogadores ou use o sistema Schüring (todos contra todos).");
}

module.exports = { colorDiff, absoluteColor, colorAllowed, canMeet, assignColors, checkRound, colorExemptIds, maxSwissRounds, roundsNumberProblem };
