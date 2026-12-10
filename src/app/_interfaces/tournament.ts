import { Category } from "./category";
import { Player } from "./player";
import { Round } from "./round";
import { Ordering } from "./_enums/_ordering";
import { Tiebreak } from "./_enums/_tiebreak";
import { TournamentType } from "./_enums/_tournament_type";

export interface Tournament{
  uuid:string;
  id?:number;
  name:string;
  tournament_type:TournamentType;
  rounds_number?:number;
  table_start_number?:number;

  // Pontos da vitória por W.O. (0, 0.5 ou 1; padrão 1).
  forfeit_win_points?:number;
  // Pontos do bye do emparceiramento no suíço (0, 0.5 ou 1; padrão 1).
  bye_points?:number;
  // Suíço: na última rodada, aceitar a exceção de cor da FIDE para os líderes.
  fide_color_exception?:boolean;
  initial_color?:string;
  requested_bye_points?:number;
  requested_bye_max?:number;
  requested_bye_last_rounds?:number;
  general_prizes?:number;
  prize_policy?:string;
  // Suíço acelerado: "NONE" ou "BAKU"; tamanho do grupo de cima (gravado na 1ª rodada).
  acceleration?:string;
  acceleration_ga_size?:number;
  acceleration_rounds?:number;
  // Todos-contra-todos em turno e returno.
  double_round_robin?:boolean;
  names_surname_first?:boolean;

  event_uuid?:string;

  tiebreaks?:Array<Tiebreak>;

  categories?:Array<Category>;

  players?:Array<Player>;

  rounds?:Array<Round>;

  ordering_sequence?:Array<Ordering>;
}
