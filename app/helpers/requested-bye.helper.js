// Bye pedido (o jogador avisa que não joga uma rodada) no suíço. O árbitro
// marca a rodada em "Rodadas Habilitadas" e escolhe os pontos (0, ½ ou 1).
// O torneio configura (regulamento):
//   requested_bye_points     pontos sugeridos ao marcar a rodada (padrão ½);
//   requested_bye_max        máximo de byes com pontos por jogador (0 = sem limite);
//   requested_bye_last_rounds nas N últimas rodadas o bye pedido vale 0 ponto
//                             (0 = permitido em todas).
// Retirada (desistência) e rodadas antes da inscrição valem 0 e não contam.

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function config(tournament) {
  return {
    points: num(tournament && tournament.requested_bye_points, 0.5),
    max: Math.max(0, Math.floor(num(tournament && tournament.requested_bye_max, 0))),
    last_rounds: Math.max(0, Math.floor(num(tournament && tournament.requested_bye_last_rounds, 0))),
    rounds_number: num(tournament && tournament.rounds_number, 0),
  };
}

// A rodada está entre as últimas em que o bye pedido não vale pontos?
function isBlockedRound(tournament, round_number) {
  const c = config(tournament);
  return c.last_rounds > 0 && Number(round_number) > c.rounds_number - c.last_rounds;
}

// Byes com pontos marcados no jogador.
function pointedByes(rounds_out) {
  const result = [];
  for (const [round, entry] of Object.entries(rounds_out || {})) {
    if (!entry || entry.status !== false || entry.not_registered) continue;
    if (Number(entry.points) > 0) result.push(Number(round));
  }
  return result;
}

// Confere as rodadas habilitadas de um jogador. Rodadas já emparceiradas
// (até last_round) não são conferidas: o que foi jogado não muda.
// Devolve null ou a mensagem do problema.
function validate(tournament, rounds_out, last_round = 0) {
  if (!tournament || tournament.tournament_type !== 'SWISS') return null;
  const c = config(tournament);
  const byes = pointedByes(rounds_out);
  const blocked = byes.filter((round) => round > last_round && isBlockedRound(tournament, round));
  if (blocked.length > 0) {
    return 'Pelo regulamento do torneio, nas '.concat(String(c.last_rounds))
      .concat(c.last_rounds === 1 ? ' última rodada' : ' últimas rodadas')
      .concat(' o bye pedido vale 0 ponto (rodada ').concat(blocked.join(', ')).concat(').');
  }
  if (c.max > 0 && byes.length > c.max) {
    return 'Pelo regulamento do torneio, cada jogador pode ter no máximo '.concat(String(c.max))
      .concat(c.max === 1 ? ' bye pedido com pontos' : ' byes pedidos com pontos')
      .concat(' (marcados: rodadas ').concat(byes.join(', ')).concat(').');
  }
  return null;
}

module.exports = { config, isBlockedRound, pointedByes, validate };
