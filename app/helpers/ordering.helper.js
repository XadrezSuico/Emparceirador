module.exports.orderingSqlField = (ordering) => {
  switch(ordering){
    case "BORNDATE":
      return ["borndate","ASC NULLS LAST"];
    case "ALPHABETICAL":
      return ["name","ASC"];
    case "INTERNAL_RATING":
      return ["int_rating","DESC"];
    case "XADREZSUICO_RATING":
      return ["xz_rating","DESC"];
    case "NATIONAL_RATING":
      return ["nat_rating","DESC"];
    case "FIDE_RATING":
      return ["fide_rating","DESC"];
    case "START_NUMBER":
      return ["start_number","ASC"];
    default:
      return null;
  }
}

// Ordem inicial padrão do suíço (FIDE C.04.2: rating; sem rating, alfabética).
// Usada quando o torneio não tem ordenação configurada e em torneios novos.
module.exports.DEFAULT_SWISS_ORDERING = ["FIDE_RATING", "NATIONAL_RATING", "ALPHABETICAL"];

module.exports.orderingFor = (tournament) => {
  let sequence = (tournament && Array.isArray(tournament.ordering_sequence)) ? tournament.ordering_sequence : [];
  if (sequence.length === 0 && tournament && tournament.tournament_type === "SWISS") return module.exports.DEFAULT_SWISS_ORDERING;
  return sequence;
};
