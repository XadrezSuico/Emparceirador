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

// Confere as rodadas habilitadas de um jogador. Só os byes com pontos novos
// (que não estavam em previous_rounds_out) são conferidos: se o regulamento
// mudar no meio do torneio, o jogador continua podendo ser editado, e o
// emparceiramento aplica a regra (ver swissAbsentPoints em round.controller).
// Rodadas já emparceiradas (até last_round) não são conferidas.
// Devolve null ou a mensagem do problema.
function validate(tournament, rounds_out, last_round = 0, previous_rounds_out = {}) {
  if (!tournament || tournament.tournament_type !== 'SWISS') return null;
  const c = config(tournament);
  const byes = pointedByes(rounds_out);
  const previous = new Set(pointedByes(previous_rounds_out));
  const added = byes.filter((round) => round > last_round && !previous.has(round));
  if (added.length === 0) return null;
  const blocked = added.filter((round) => isBlockedRound(tournament, round));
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

// Pontos do bye pedido na hora de emparceirar a rodada, aplicando o
// regulamento atual: 0 nas últimas rodadas bloqueadas e depois do máximo de
// byes com pontos (contando os das rodadas anteriores).
function pointsAtPairing(tournament, rounds_out, round_number) {
  const entry = (rounds_out || {})[round_number];
  const points = (entry && Number(entry.points) > 0) ? Number(entry.points) : 0;
  if (points === 0 || !tournament || tournament.tournament_type !== 'SWISS') return points;
  if (isBlockedRound(tournament, round_number)) return 0;
  const c = config(tournament);
  if (c.max > 0) {
    const earlier = pointedByes(rounds_out).filter((round) => round < round_number && !isBlockedRound(tournament, round));
    if (earlier.length >= c.max) return 0;
  }
  return points;
}

module.exports = { config, isBlockedRound, pointedByes, validate, pointsAtPairing };
