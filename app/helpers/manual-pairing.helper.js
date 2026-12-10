// Ajuste manual do emparceiramento pelo árbitro (rodada mais recente do suíço).
//
// Duas operações, que juntas permitem chegar a qualquer emparceiramento:
// - SWAP_COLORS: inverte as cores de uma mesa (os resultados acompanham os jogadores);
// - SWAP_PLAYERS: troca dois jogadores de lugar (entre mesas, ou com quem está de bye).
//   Quem vai para o lugar do bye recebe o bye (bye_outcome 'PAB', padrão) ou fica
//   ausente com 0 ponto (bye_outcome 'ABSENT'): é o caso do jogador que não veio,
//   cujo adversário passa a jogar com quem estava de bye.
//
// As mesas aqui são objetos simples com os campos do model de emparceiramento.
// Nada é gravado: applyAction devolve as mesas alteradas e warnings() diz quais
// regras do suíço elas quebram (o árbitro pode confirmar mesmo assim).
const swissRules = require('./swiss-rules.helper');
const { TYPE } = require('./unplayed-rounds.helper');

const SIDES = ['a', 'b'];

function swapSides(board) {
  return {
    ...board,
    player_a_uuid: board.player_b_uuid, player_b_uuid: board.player_a_uuid,
    player_a_result: board.player_b_result, player_b_result: board.player_a_result,
    player_a_wo: board.player_b_wo, player_b_wo: board.player_a_wo,
  };
}

function locate(boards, uuid) {
  for (const board of boards) {
    for (const side of SIDES) {
      if (uuid && board['player_'.concat(side).concat('_uuid')] === uuid) return { board, side };
    }
  }
  return null;
}

// Devolve { ok: 1, changed: [mesas alteradas] } ou { ok: 0, message }.
// Nº da mesa como o árbitro vê na tela (com o nº inicial das mesas do torneio,
// como PairingDTO.convertToExport).
function boardLabel(board, table_start_number = 1) {
  return String((Number(board.number) || 0) + (Number(table_start_number) || 1) - 1);
}

function applyAction(boards, action, names = new Map(), table_start_number = 1) {
  const name = (uuid) => names.get(uuid) || 'O jogador';
  action = action || {};

  if (action.type === 'SWAP_COLORS') {
    const board = boards.find((b) => b.uuid === action.pairing_uuid);
    if (!board) return { ok: 0, message: 'Mesa não encontrada nesta rodada.' };
    if (board.is_bye || !board.player_b_uuid) return { ok: 0, message: 'Esta mesa não tem adversário: não há cores a inverter.' };
    return { ok: 1, changed: [swapSides(board)] };
  }

  if (action.type === 'SWAP_PLAYERS') {
    const x = action.player_x_uuid, y = action.player_y_uuid;
    const outcome = action.bye_outcome || 'PAB';
    if (outcome !== 'PAB' && outcome !== 'ABSENT') return { ok: 0, message: 'Opção do bye desconhecida.' };
    if (!x || !y || x === y) return { ok: 0, message: 'Escolha dois jogadores diferentes.' };
    const at_x = locate(boards, x), at_y = locate(boards, y);
    if (!at_x) return { ok: 0, message: name(x).concat(' não está nesta rodada.') };
    if (!at_y) return { ok: 0, message: name(y).concat(' não está nesta rodada.') };
    if (at_x.board === at_y.board) {
      return { ok: 0, message: 'Os dois jogadores estão na mesma mesa. Para trocar as cores, use "Inverter cores".' };
    }
    for (const [uuid, at] of [[x, at_x], [y, at_y]]) {
      if (at.board.bye_type === 'ABSENT') {
        return { ok: 0, message: name(uuid).concat(' está ausente nesta rodada e não pode ser trocado. Para mudar isso, desfaça a rodada.') };
      }
      if (!at.board.is_bye && at.board.have_result) {
        return { ok: 0, message: 'A mesa '.concat(boardLabel(at.board, table_start_number)).concat(' já tem resultado. Apague o resultado (botão "Vazio") antes de trocar os jogadores.') };
      }
    }
    const board_x = { ...at_x.board }, board_y = { ...at_y.board };
    board_x['player_'.concat(at_x.side).concat('_uuid')] = y;
    board_y['player_'.concat(at_y.side).concat('_uuid')] = x;
    if (outcome === 'ABSENT') {
      const bye = [board_x, board_y].find((b) => b.is_bye);
      if (!bye) return { ok: 0, message: 'Nenhum dos dois jogadores está de bye: a opção "ausente" não se aplica.' };
      bye.bye_type = 'ABSENT';
      bye.player_a_result = 0;
      bye.player_b_result = 0;
    }
    return { ok: 1, changed: [board_x, board_y] };
  }

  return { ok: 0, message: 'Ajuste de emparceiramento desconhecido.' };
}

// Dados de cada jogador até a rodada anterior, a partir do histórico de
// unplayed-rounds.buildHistory: cores e adversários das partidas jogadas
// (W.O. não conta) e se já recebeu bye ou vitória sem jogar.
function playerRules(history, uuid) {
  const rounds = (history.get(uuid) || []).filter(Boolean);
  const played = rounds.filter((entry) => entry.type === TYPE.PLAYED);
  return {
    score: rounds.reduce((sum, entry) => sum + (Number(entry.points) || 0), 0),
    colors: played.map((entry) => entry.color),
    opponents: new Map(played.map((entry) => [entry.opponent_uuid, entry.round])),
    receivedBye: rounds.some((entry) => entry.type === TYPE.PAB || (entry.type === TYPE.FORFEIT_WIN && Number(entry.points) >= 1)),
  };
}

// Líderes dispensados da regra de cor na última rodada (ver swissRules.colorExemptIds).
function colorExemptUuids(history, round_number, rounds_number, enabled) {
  const players = [...history.keys()].map((uuid) => ({ id: uuid, score: playerRules(history, uuid).score }));
  return swissRules.colorExemptIds(players, round_number, rounds_number, enabled);
}

// Regras do suíço que as mesas alteradas quebram, em texto para o árbitro.
function warnings(changed, history, names = new Map(), color_exempt = new Set(), table_start_number = 1) {
  const name = (uuid) => names.get(uuid) || 'jogador';
  const list = [];
  for (const board of changed) {
    const prefix = (board.is_bye) ? 'Bye: ' : 'Mesa '.concat(boardLabel(board, table_start_number)).concat(': ');
    if (board.is_bye) {
      if (board.bye_type === 'PAB' && playerRules(history, board.player_a_uuid).receivedBye) {
        list.push(prefix.concat(name(board.player_a_uuid)).concat(' já recebeu bye (ou vitória sem jogar) antes; pelas regras, ninguém recebe o bye duas vezes.'));
      }
      continue;
    }
    const white = playerRules(history, board.player_a_uuid);
    const black = playerRules(history, board.player_b_uuid);
    if (white.opponents.has(board.player_b_uuid)) {
      list.push(prefix.concat(name(board.player_a_uuid)).concat(' e ').concat(name(board.player_b_uuid))
        .concat(' já se enfrentaram na rodada ').concat(String(white.opponents.get(board.player_b_uuid))).concat('.'));
    }
    if (color_exempt.has(board.player_a_uuid) || color_exempt.has(board.player_b_uuid)) continue;
    if (!swissRules.colorAllowed(white.colors, 'w')) {
      list.push(prefix.concat(name(board.player_a_uuid)).concat(' jogaria de Brancas pela 3ª vez seguida ou com diferença de cores acima de 2.'));
    }
    if (!swissRules.colorAllowed(black.colors, 'b')) {
      list.push(prefix.concat(name(board.player_b_uuid)).concat(' jogaria de Negras pela 3ª vez seguida ou com diferença de cores acima de 2.'));
    }
  }
  return list;
}

module.exports = { applyAction, warnings, playerRules, colorExemptUuids };
