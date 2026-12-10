import { CategoriesTournamentComponent } from './../categories-tournament/categories-tournament.component';
import { PlayersTournamentComponent } from './../players-tournament/players-tournament.component';
import { PairingsTournamentComponent } from './../pairings-tournament/pairings-tournament.component';
import { Ordering } from './../../../../../../_interfaces/_enums/_ordering';
import { Component, EventEmitter, Input, OnInit, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { faArrowAltCircleDown, faArrowAltCircleUp, faListAlt, faQuestionCircle, faTimesCircle } from '@fortawesome/free-regular-svg-icons';
import { faChessBoard, faCog, faMedal, faUsers, faPlusCircle } from '@fortawesome/free-solid-svg-icons';
import { NgbNav, NgbNavChangeEvent } from '@ng-bootstrap/ng-bootstrap';
import { ElectronService } from '../../../../../../core/services';
import { Tournament } from '../../../../../../_interfaces/tournament';
import { TournamentType } from '../../../../../../_interfaces/_enums/_tournament_type';
import { Subject } from 'rxjs';
import { Tiebreak } from '../../../../../../_interfaces/_enums/_tiebreak';

import Swal from 'sweetalert2';

@Component({
    selector: 'app-dashboard-tournament',
    templateUrl: './dashboard-tournament.component.html',
    styleUrls: ['./dashboard-tournament.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class DashboardTournamentComponent implements OnInit {
  players_icon = faUsers;
  pairings_icon = faChessBoard;
  results_icon = faListAlt;
  categories_icon = faMedal;
  edit_icon = faCog;
  help_icon = faQuestionCircle;

  add_icon = faPlusCircle;
  up_icon = faArrowAltCircleUp;
  down_icon = faArrowAltCircleDown;
  x_icon = faTimesCircle;

  @ViewChild(PlayersTournamentComponent)
  private playersTournamentComponent: PlayersTournamentComponent;

  @ViewChild(PairingsTournamentComponent)
  private pairingsTournamentComponent: PairingsTournamentComponent;

  @ViewChild(CategoriesTournamentComponent)
  private categoriesTournamentComponent: CategoriesTournamentComponent;

  @ViewChild('nav')
  private nav: NgbNav;

  // Configuração como estava no banco (para saber se há alterações não salvas).
  private config_snapshot: string = '';

  list_orderings = [
    {
      name: "Rating Interno",
      value: Ordering.INTERNAL_RATING
    },
    {
      name: "Rating XadrezSuíço",
      value: Ordering.XADREZSUICO_RATING
    },
    {
      name: "Rating Nacional",
      value: Ordering.NATIONAL_RATING
    },
    {
      name: "Rating FIDE",
      value: Ordering.FIDE_RATING
    },
    {
      name: "Data de Nascimento",
      value: Ordering.BORNDATE
    },
    {
      name: "Ordem Alfabética do Nome",
      value: Ordering.ALPHABETICAL
    },
  ]
  list_orderings_not_selected:Array<any> = [
  ]




  @Input()
  event_uuid;

  @Input()
  tournament_uuid;

  @Output()
  new_tournament_event_emitter = new EventEmitter<string>();

  @Output()
  is_requesting_emmiter = new EventEmitter<boolean>();

  tournament:Tournament = {
    uuid:'',
    name:'',
    rounds_number:0,
    tournament_type: TournamentType.SWISS,
    ordering_sequence: [],
    tiebreaks: [],
    categories: []
  };


  tournament_edit:Tournament = {
    uuid:'',
    name:'',
    rounds_number:0,
    tournament_type: TournamentType.SWISS,
    forfeit_win_points: 1,
    bye_points: 1,
    // Torneio novo: exceção de cor da FIDE e "Sobrenome, Nome" ligados por padrão.
    fide_color_exception: true,
    initial_color: "WHITE",
    requested_bye_points: 0.5,
    requested_bye_max: 0,
    requested_bye_last_rounds: 0,
    general_prizes: 0,
    prize_policy: "ONE_PRIZE",
    acceleration: "NONE",
    double_round_robin: false,
    names_surname_first: true
  };

  last_round_number:number = 0;
  selected_round_number:number = 0;

  tournament_status = {
    message: ""
  }

  constructor(
    private electronService: ElectronService
  ) { }

  ngOnInit() {
    this.init();
  }

  requestingChange(is_requesting:boolean){
    this.is_requesting_emmiter.emit(is_requesting);
  }

  async init(){
    if(this.tournament_uuid){
      await this.get();
      this.getTiebreaks();
    }
  }

  async get(){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.tournaments.get", this.tournament_uuid);
    if(retorno.ok){
      this.tournament = retorno.tournament;
      this.tournament_edit = JSON.parse(JSON.stringify(retorno.tournament));


      this.registerNotSelectedOrdering();
      this.config_snapshot = JSON.stringify(this.tournament_edit);

      await this.getLastRound();

      await this.onResultChange();
    }
  }

  async getLastRound(){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.getLastRound", this.tournament_uuid);
    if(retorno.ok){
      this.last_round_number = retorno.round.number;
      this.selected_round_number = retorno.round.number;

      // if(this.pairingsTournamentComponent) this.pairingsTournamentComponent.newRoundEvent(this.selected_round_number);
    }
  }



  // Devolve true se gravou.
  async save(): Promise<boolean>{
    let retorno;
    if(this.tournament_uuid){
      if(this.last_round_number > this.tournament_edit.rounds_number && this.tournament_edit.tournament_type === TournamentType.SWISS){
        // error
        Swal.fire({
          title: 'Erro!',
          text: "O número de rodadas que deseja limitar o evento é menor que o número de rodadas emparceiradas.",
          icon: 'error',
          confirmButtonText: 'Fechar'
        });
      }else{
        retorno = await this.electronService.ipcRenderer.invoke("controller.tournaments.update", this.tournament_uuid, this.tournament_edit);
        if(retorno.ok === 1){
          Swal.fire((retorno.info) ? {
            title: 'Torneio atualizado',
            text: retorno.info,
            icon: 'info',
            confirmButtonText: 'Fechar',
          } : {
            title: 'Sucesso!',
            text: 'Torneio atualizado com sucesso!',
            icon: 'success',
            confirmButtonText: 'Fechar',
            toast: true,
            position: 'top-right',
            timer: 3000,
            timerProgressBar: true,
          });
          await this.get();
          if(this.last_round_number > 0){
            await this.updateStandings();
          }
          return true;
        }else{
          Swal.fire({
            title: 'Erro!',
            text: retorno.message,
            icon: 'error',
            confirmButtonText: 'Fechar'
          });
        }
      }

    }else{
      retorno = await this.electronService.ipcRenderer.invoke("controller.tournaments.create", this.event_uuid, this.tournament_edit);

      if(retorno.ok){
        this.new_tournament_event_emitter.emit(retorno.data.uuid);

        this.tournament = {
          uuid:'',
          name:'',
          tournament_type: TournamentType.SWISS,
          rounds_number:0,
          ordering_sequence: [],
          tiebreaks: [],
          categories: []
        };
        this.tournament_edit = {
          uuid:'',
          name:'',
          tournament_type: TournamentType.SWISS,
          rounds_number:0,
          forfeit_win_points: 1,
          bye_points: 1,
          fide_color_exception: true,
          initial_color: "WHITE",
          requested_bye_points: 0.5,
          requested_bye_max: 0,
          requested_bye_last_rounds: 0,
          general_prizes: 0,
          prize_policy: "ONE_PRIZE",
          acceleration: "NONE",
          double_round_robin: false,
          names_surname_first: true
        };

        Swal.fire({
          title: 'Sucesso!',
          text: 'Torneio criado com sucesso!',
          icon: 'success',
          confirmButtonText: 'Fechar',
          toast: true,
          position: 'top-right',
          timer: 3000,
          timerProgressBar: true,
        });
      }else{
        Swal.fire({
          title: 'Erro!',
          text: retorno.message,
          icon: 'error',
          confirmButtonText: 'Fechar'
        });
      }
    }
    return false;
  }

  isConfigDirty(): boolean {
    return !!this.tournament_uuid && this.config_snapshot !== '' && JSON.stringify(this.tournament_edit) !== this.config_snapshot;
  }

  // Ao sair da Configuração com alterações não salvas, pergunta o que fazer.
  // Não salva sozinho: salvar pode recalcular rodadas já jogadas (pontos do bye
  // e do W.O.) ou ser recusado (ex.: número de rodadas menor que o jogado).
  async onNavChange(event: NgbNavChangeEvent){
    if(event.activeId !== 'config' || !this.isConfigDirty()) return;
    event.preventDefault();
    let answer = await Swal.fire({
      title: 'Salvar a configuração?',
      text: 'Há alterações na configuração do torneio que ainda não foram salvas.',
      icon: 'question',
      showDenyButton: true,
      showCancelButton: true,
      confirmButtonText: 'Salvar',
      denyButtonText: 'Descartar alterações',
      cancelButtonText: 'Continuar editando',
    });
    if(answer.isConfirmed){
      if(await this.save()) this.nav.select(event.nextId);
    }else if(answer.isDenied){
      this.tournament_edit = JSON.parse(this.config_snapshot);
      this.registerNotSelectedOrdering();
      this.nav.select(event.nextId);
    }
  }

  getSystemType(){
    switch(this.tournament.tournament_type){
      case TournamentType.SWISS:
        return "Suíço em ".concat(String(this.tournament.rounds_number)).concat(" rodada(s)")
          .concat((this.tournament.acceleration === "BAKU") ? ", acelerado (Baku)" : "");
      case TournamentType.SCHURING:
        return "Round-Robin/Schüring/Todos-contra-todos".concat((this.tournament.double_round_robin) ? ", turno e returno" : "");
    }
  }

  // Resumo da aceleração Baku (FIDE C.04.7) para o número de rodadas em edição.
  // Mesma regra de app/helpers/baku.helper.js (FIDE C.04.7), aqui só para o texto
  // de ajuda, que acompanha o número de rodadas enquanto o árbitro edita.
  bakuDescription(): string {
    // Depois da 1ª rodada valem o número de rodadas e o grupo de cima gravados nela.
    const paired = this.last_round_number > 0;
    const rounds = (paired && this.tournament.acceleration_rounds)
      ? Number(this.tournament.acceleration_rounds)
      : Number(this.tournament_edit.rounds_number) || 0;
    // A última rodada nunca é acelerada (se o número de rodadas cair depois da 1ª).
    const current_rounds = Number(this.tournament_edit.rounds_number) || 0;
    const planned = Math.ceil(rounds / 2);
    const accelerated = (current_rounds > 0) ? Math.min(planned, current_rounds - 1) : planned;
    const full = Math.min(Math.ceil(planned / 2), accelerated);
    if (accelerated < 1) return "";
    const range = (from: number, to: number) => (from === to) ? String(from) : String(from).concat(" a ").concat(String(to));
    let text = "Com ".concat(String(rounds)).concat(" rodadas: 1 ponto virtual nas rodadas ").concat(range(1, full));
    if (accelerated > full) text = text.concat(" e ½ ponto nas rodadas ").concat(range(full + 1, accelerated));
    const ga = (paired && this.tournament.acceleration_ga_size)
      ? "nºs 1 a ".concat(String(this.tournament.acceleration_ga_size))
      : "a primeira metade dos inscritos, arredondada para cima até um número par";
    return text.concat(". Grupo de cima: ").concat(ga).concat(".");
  }

  getTournamentStatus(){
    if(this.last_round_number === 0){
      return "Aguardando Emparceiramento Inicial";
    }else{
      return "Rodada ".concat(String(this.last_round_number)).concat(" - Aguardando Resultados");
    }
  }


  getOrderingName(ordering){
    switch(ordering){
      case Ordering.ALPHABETICAL:
        return "Ordem Alfabética do Nome";
      case Ordering.BORNDATE:
        return "Data de Nascimento";
      case Ordering.FIDE_RATING:
        return "Rating FIDE";
      case Ordering.INTERNAL_RATING:
        return "Rating Interno";
      case Ordering.NATIONAL_RATING:
        return "Rating Nacional";
      case Ordering.XADREZSUICO_RATING:
        return "Rating XadrezSuíço";
    }
  }

  registerNotSelectedOrdering(){
    if(!this.tournament_edit.ordering_sequence){
      this.tournament_edit.ordering_sequence = [];
    }

    this.list_orderings_not_selected = [];

    let orderings = [];

    for(let ordering_item of this.list_orderings){
      if(!this.tournament_edit.ordering_sequence.includes(ordering_item.value)){
        this.list_orderings_not_selected.push(ordering_item);
      }
    }
  }

  async onNewRound(event:string){
    if(event !== "0"){
      let retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.get",event);
      if(retorno.ok === 1){
        this.last_round_number = retorno.round.number;
        this.selected_round_number = this.last_round_number;

        // A 1ª rodada pode mudar o torneio (cor inicial sorteada): recarrega os dados.
        if(Number(retorno.round.number) === 1){
          let tournament_request = await this.electronService.ipcRenderer.invoke("controller.tournaments.get", this.tournament_uuid);
          if(tournament_request && tournament_request.ok === 1){
            this.tournament = tournament_request.tournament;
            this.tournament_edit = JSON.parse(JSON.stringify(tournament_request.tournament));
            this.registerNotSelectedOrdering();
            this.config_snapshot = JSON.stringify(this.tournament_edit);
          }
        }

        this.onResultChange();
      }
    }else{
      this.last_round_number = 0;
      this.selected_round_number = this.last_round_number;

      this.onResultChange();
    }
  }

  async onRoundChange(){
    // alert("round changed - number: ".concat(String(this.selected_round_number)));
    // if(this.pairingsTournamentComponent) this.pairingsTournamentComponent.roundChangedEvent(this.selected_round_number);
  }

  async getRoundsNumber(){
    let number:Array<number> = [];

    for(let i = 0; i < this.last_round_number; i++){
      number[i] = i;
    }

    return number;
  }

  async updateStandings(){
    let first_round_request = await this.electronService.ipcRenderer.invoke("controller.rounds.getByNumber",this.tournament.uuid,1);
    if(first_round_request.ok === 1){
      await this.electronService.ipcRenderer.invoke("controller.rounds.updateStandings",first_round_request.round.uuid);
    }
  }

  addOrdering(ordering){
    if(this.tournament_edit.ordering_sequence){
      if(!this.tournament_edit.ordering_sequence.includes(ordering)){
        this.tournament_edit.ordering_sequence.push(ordering);
      }

      this.registerNotSelectedOrdering();
    }
  }

  putToUpOrdering(i){
    if(this.tournament_edit.ordering_sequence){
      if(i > 0){
        let item_to_put_in_up_position = this.tournament_edit.ordering_sequence[i];
        let item_to_put_in_down_position = this.tournament_edit.ordering_sequence[i-1];

        this.tournament_edit.ordering_sequence[i-1] = item_to_put_in_up_position;
        this.tournament_edit.ordering_sequence[i] = item_to_put_in_down_position;
      }
    }
  }
  putToDownOrdering(i){
    if(this.tournament_edit.ordering_sequence){
      let item_to_put_in_up_position = this.tournament_edit.ordering_sequence[i+1];
      let item_to_put_in_down_position = this.tournament_edit.ordering_sequence[i];

      this.tournament_edit.ordering_sequence[i] = item_to_put_in_up_position;
      this.tournament_edit.ordering_sequence[i+1] = item_to_put_in_down_position;
    }
  }
  removeOrdering(i){
    if(this.tournament_edit.ordering_sequence){
      if(i < this.tournament_edit.ordering_sequence.length && i >= 0){
        this.tournament_edit.ordering_sequence.splice(i,1);

        this.registerNotSelectedOrdering();
      }
    }
  }


  counter(i: number) {
    return new Array(i+1);
  }


  async onResultChange(){
    if(Number(this.selected_round_number) === Number(this.last_round_number)){
      if(this.last_round_number === 0){
        this.tournament_status = {
          message: "Aguardando Emparceiramento Inicial"
        }
      }else if(Number(this.tournament.rounds_number) === this.last_round_number){
        let retorno_last_round = await this.electronService.ipcRenderer.invoke("controller.rounds.getLastRound", this.tournament_uuid);
        if(retorno_last_round.ok === 1){
          let retorno = await this.electronService.ipcRenderer.invoke("controller.pairings.isAllPairingsWithResult", retorno_last_round.round.uuid);
          if(retorno.ok === 1){
            if(retorno.result){
              this.tournament_status = {
                message: "Torneio Finalizado"
              }
            }else{
              this.tournament_status = {
                message: "Última rodada - Aguardando resultados"
              }
            }
          }else{
            this.tournament_status = {
              message: "Última rodada."
            }
          }
        }else{
          this.tournament_status = {
            message: "Última rodada"
          }
        }
      }else{
        let  retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.canGenerateNewRound", this.tournament_uuid);
        if(retorno.ok){
          if(retorno.result){
            this.tournament_status = {
              message: "Apto para emparceiramento"
            }
          }else{
            this.tournament_status = {
              message: retorno.message
            }
          }
        }else{
          this.tournament_status = {
            message: "-"
          }
        }
      }
    }else{
      this.tournament_status = {
        message: "A rodada selecionada não é a mais atual"
      }
    }
  }



  tiebreaks:Array<any> = [];
  tiebreak_types:Array<any> = [];
  tiebreaks_by_id = {};
  tiebreaks_not_selected:Array<any> = [];

  getTiebreak(tiebreak_id){
    if(this.tiebreaks_by_id[tiebreak_id])
    return this.tiebreaks_by_id[tiebreak_id].name;

    return "-";
  }

  getTiebreakDescription(tiebreak_id){
    if(this.tiebreaks_by_id[tiebreak_id])
    return this.tiebreaks_by_id[tiebreak_id].description;

    return "";
  }

  async getTiebreaks(){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.tiebreaks.get");
    this.tiebreaks = [];
    this.tiebreaks_by_id = {};

    if(retorno.ok){
      let i = 0;
      let j = 0;
      for(let tiebreak of retorno.tiebreaks){
        switch(this.tournament_edit.tournament_type){
          case TournamentType.SWISS:
            if(tiebreak.is_swiss){
              this.tiebreak_types[this.tiebreak_types.length] = tiebreak;
            }
            break;
          case TournamentType.SCHURING:
            if(tiebreak.is_schuring){
              this.tiebreak_types[this.tiebreak_types.length] = tiebreak;
            }
        }
        this.tiebreaks[this.tiebreaks.length] = tiebreak;
        this.tiebreaks_by_id[tiebreak.id] = tiebreak;
      }


      this.registerNotSelectedTiebreaks();
    }
  }


  registerNotSelectedTiebreaks(){
    if(!this.tournament_edit.tiebreaks){
      this.tournament_edit.tiebreaks = [];
    }

    this.tiebreaks_not_selected = [];

    for(let tiebreak of this.tiebreak_types){
      if(!this.tournament_edit.tiebreaks.includes(tiebreak.id)){
        this.tiebreaks_not_selected.push(tiebreak);
      }
    }
  }

  addTiebreak(tiebreak_id){
    if(this.tournament_edit.tiebreaks){
      if(!this.tournament_edit.tiebreaks.includes(tiebreak_id)){
        this.tournament_edit.tiebreaks.push(tiebreak_id);
      }

      this.registerNotSelectedTiebreaks();
    }
  }

  putToUpTiebreak(i){
    if(this.tournament_edit.tiebreaks){
      if(i > 0){
        let item_to_put_in_up_position = this.tournament_edit.tiebreaks[i];
        let item_to_put_in_down_position = this.tournament_edit.tiebreaks[i-1];

        this.tournament_edit.tiebreaks[i-1] = item_to_put_in_up_position;
        this.tournament_edit.tiebreaks[i] = item_to_put_in_down_position;
      }
    }
  }
  putToDownTiebreak(i){
    if(this.tournament_edit.tiebreaks){
      let item_to_put_in_up_position = this.tournament_edit.tiebreaks[i+1];
      let item_to_put_in_down_position = this.tournament_edit.tiebreaks[i];

      this.tournament_edit.tiebreaks[i] = item_to_put_in_up_position;
      this.tournament_edit.tiebreaks[i+1] = item_to_put_in_down_position;
    }
  }
  removeTiebreak(i){
    if(this.tournament_edit.tiebreaks){
      if(i < this.tournament_edit.tiebreaks.length && i >= 0){
        this.tournament_edit.tiebreaks.splice(i,1);

        this.registerNotSelectedTiebreaks();
      }
    }
  }
}
