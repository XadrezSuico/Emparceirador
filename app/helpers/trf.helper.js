// Monta o arquivo TRF (formato de torneio da FIDE, TRF(x)/TRF-2026) usado
// internamente para pedir o emparceiramento ao bbpPairings. Não é uma
// exportação para o usuário.
//
// Linha de jogador (colunas a partir de 1):
//   1-3 "001", 5-8 nº de emparceiramento, 15-47 nome, 81-84 pontos,
//   86-89 posição; cada rodada ocupa 10 colunas a partir da 92:
//   oponente (4), espaço, cor (w/b/-), espaço, resultado.
//
// Resultados usados:
//   1 = 0            partida jogada (vitória, empate, derrota)
//   U                bye do emparceiramento (valor em BBU)
//   F H Z            rodada sem jogar valendo 1, ½ ou 0 ponto: W.O. e ausência.
//                    Pela FIDE, W.O. não conta como partida jogada (C.04.2), então
//                    não entra no histórico de cores nem impede o reencontro.
// Na rodada a emparceirar, "0000 - Z/H/F" marca quem não deve ser emparceirado.
//
// Aceleração (suíço acelerado, helpers/baku.helper.js): uma linha por jogador
// com pontos virtuais, no formato XXA do JaVaFo/bbpPairings:
//   "XXA", nº de emparceiramento nas colunas 5-8 e, a partir da coluna 10, um
//   campo de 5 colunas por rodada (rodada 1 primeiro) com os pontos "pp.p".
const { TYPE } = require('./unplayed-rounds.helper');

function unplayedCode(points) {
  if (points >= 1) return 'F';
  if (points >= 0.5) return 'H';
  return 'Z';
}

function pointsText(points) {
  return Number(points).toFixed(1).padStart(4);
}

// entry: item do histórico (helpers/unplayed-rounds: { type, points, opponent_uuid, color })
// id_by_uuid: nº de emparceiramento de cada jogador.
function roundCell(entry, id_by_uuid, bye_points) {
  if (!entry) return '0000 - Z';
  if (entry.type === TYPE.PLAYED) {
    const opponent = id_by_uuid.get(entry.opponent_uuid);
    if (!opponent) throw new Error('adversário fora do torneio');
    const result = (entry.points >= 1) ? '1' : (entry.points >= 0.5 ? '=' : '0');
    if (![0, 0.5, 1].includes(Number(entry.points))) throw new Error('resultado não suportado: ' + entry.points);
    return String(opponent).padStart(4) + ' ' + entry.color + ' ' + result;
  }
  if (entry.type === TYPE.PAB && Number(entry.points) === Number(bye_points)) return '0000 - U';
  return '0000 - ' + unplayedCode(Number(entry.points));
}

// players: [{ uuid, name, id }] ordenados pelo nº de emparceiramento (id 1..n)
// history: Map uuid -> [ , rodada1, rodada2, ...] (helpers/unplayed-rounds.buildHistory)
// next_round: número da rodada a emparceirar
// absent: Map uuid -> pontos de quem não joga a próxima rodada
// initial_color: cor do nº 1 na 1ª rodada, "WHITE" (padrão) ou "BLACK".
// acceleration: Map uuid -> [virtuais da rodada 1, da 2, ...] (opcional).
function buildTrf({ name, rounds_number, bye_points, players, history, next_round, absent, initial_color = 'WHITE', acceleration = new Map() }) {
  const id_by_uuid = new Map(players.map(p => [p.uuid, p.id]));
  const lines = [
    '012 ' + String(name || 'Torneio').replace(/[\r\n]/g, ' ').slice(0, 80),
    'XXR ' + String(rounds_number),
    // Cor do nº 1 na 1ª rodada (C.04.3: cor inicial definida antes do sorteio).
    'XXC ' + ((initial_color === 'BLACK') ? 'black1' : 'white1'),
    'BBU ' + pointsText(bye_points),
  ];
  for (const player of players) {
    const rounds = history.get(player.uuid) || [];
    let points = 0;
    const cells = [];
    for (let round = 1; round < next_round; round++) {
      const entry = rounds[round];
      if (entry) points += Number(entry.points) || 0;
      cells.push(roundCell(entry, id_by_uuid, bye_points));
    }
    if (absent.has(player.uuid)) cells.push('0000 - ' + unplayedCode(Number(absent.get(player.uuid)) || 0));

    // Nome sem acentos problemáticos não é exigido, mas o campo tem 33 colunas.
    const display_name = String(player.name || '').replace(/[\r\n]/g, ' ').padEnd(33).slice(0, 33);
    let line = '001 ' + String(player.id).padStart(4) + ' '.repeat(6) + display_name;
    line = line.padEnd(80) + pointsText(points) + ' ' + String(player.id).padStart(4);
    cells.forEach((cell, i) => { line = line.padEnd(91 + 10 * i) + cell; });
    lines.push(line);
  }
  for (const player of players) {
    const values = acceleration.get(player.uuid);
    if (!values || values.length === 0) continue;
    lines.push('XXA ' + String(player.id).padStart(4) + values.map(v => ' ' + pointsText(v)).join(''));
  }
  return lines.join('\n') + '\n';
}

// Saída do bbpPairings: 1ª linha = nº de pares; depois "brancas negras" (negras 0 = bye).
function parsePairings(text) {
  const rows = String(text).trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const count = Number(rows.shift());
  if (!Number.isInteger(count) || count !== rows.length) throw new Error('saída do bbpPairings inválida');
  const pairs = [];
  let bye = null;
  for (const row of rows) {
    const [white, black] = row.split(/\s+/).map(Number);
    if (!Number.isInteger(white) || !Number.isInteger(black)) throw new Error('saída do bbpPairings inválida');
    if (black === 0) {
      if (bye !== null) throw new Error('mais de um bye na saída do bbpPairings');
      bye = white;
    } else {
      pairs.push([white, black]);
    }
  }
  return { pairs, bye };
}

module.exports = { buildTrf, parsePairings, roundCell, unplayedCode };
