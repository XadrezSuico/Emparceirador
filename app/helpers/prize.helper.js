// Premiação do torneio a partir da classificação de uma rodada (normalmente a
// final).
//
// - Classificação geral: os `general_prizes` primeiros.
// - Cada categoria: os `prizes` primeiros da categoria, na ordem da
//   classificação geral (que já aplica os desempates do torneio).
// - prize_policy "ONE_PRIZE" (padrão): cada jogador recebe um prêmio só; os
//   premiados na geral saem da lista das categorias (o seguinte sobe).
//   "ACCUMULATE": pode receber o da geral e o da categoria.
// - Empate total (mesma colocação dividida) é sinalizado em `tied`, para o
//   árbitro aplicar o regulamento (divisão do prêmio, por exemplo).
//
// standings: classificação ordenada (place, points, player.uuid, category.uuid).
function build({ standings, categories, general_prizes, prize_policy }) {
  const one_prize = prize_policy !== 'ACCUMULATE';
  const tiedPlaces = new Map();
  for (const s of standings) tiedPlaces.set(s.place, (tiedPlaces.get(s.place) || 0) + 1);
  const entry = (s, prize) => ({
    prize,
    place: s.place,
    tied: tiedPlaces.get(s.place) > 1,
    points: Number(s.points),
    player: s.player,
    category: s.category || null,
  });

  const awarded = new Set();
  const general = standings.slice(0, Math.max(0, Number(general_prizes) || 0)).map((s, i) => {
    awarded.add(s.player.uuid);
    return entry(s, i + 1);
  });

  const by_category = (categories || []).filter((c) => Number(c.prizes) > 0).map((category) => {
    const winners = [];
    for (const s of standings) {
      if (winners.length >= Number(category.prizes)) break;
      const category_uuid = (s.category && s.category.uuid) || s.category_uuid || (s.player && s.player.category_uuid);
      if (category_uuid !== category.uuid) continue;
      if (one_prize && awarded.has(s.player.uuid)) continue;
      winners.push(entry(s, winners.length + 1));
    }
    if (one_prize) winners.forEach((w) => awarded.add(w.player.uuid));
    return { category: { uuid: category.uuid, name: category.name, abbr: category.abbr, prizes: Number(category.prizes) }, winners };
  });

  return { general, categories: by_category, policy: one_prize ? 'ONE_PRIZE' : 'ACCUMULATE' };
}

module.exports = { build };
