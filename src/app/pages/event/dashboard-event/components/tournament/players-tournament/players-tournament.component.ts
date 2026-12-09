import { Ordering } from './../../../../../../_interfaces/_enums/_ordering';
import { Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ElectronService } from '../../../../../../core/services';
import { Category } from '../../../../../../_interfaces/category';
import { Player } from '../../../../../../_interfaces/player';

import Swal from 'sweetalert2';
import {jsPDF} from 'jspdf';
import { faCheck, faTimes } from '@fortawesome/free-solid-svg-icons';

@Component({
    selector: 'app-players-tournament',
    templateUrl: './players-tournament.component.html',
    styleUrls: ['./players-tournament.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PlayersTournamentComponent implements OnInit {

  icon_check = faCheck;
  icon_x = faTimes;

  @Input()
  tournament_uuid;
  @Input()
  tournament;


  @Input()
  last_round_number;
  @Input()
  selected_round_number;

  @Output()
  is_requesting_emmiter = new EventEmitter<boolean>();

  players:Array<Player> = [];

  player:Player = {
    uuid:'',
    start_number:0,
    name:'',
    city: {
      uuid: '',
      name:''
    },
    club: {
      uuid: '',
      name:''
    },
    category_uuid: ''
  };


  player_from:Player = {
    uuid:'',
    start_number:0,
    name:'',
    city: {
      uuid: '',
      name:''
    },
    club: {
      uuid: '',
      name:''
    },
    category_uuid: ''
  };



  categories:Array<Category> = [];

  constructor(
    private electronService: ElectronService,
    private modalService: NgbModal
  ) { }

  ngOnInit() {
    if(this.tournament_uuid){
      this.list();

      this.categories_list();
    }
  }
  async list(){
    let  retorno = await this.electronService.ipcRenderer.invoke("controller.players.listByTournament", this.tournament_uuid, [Ordering.START_NUMBER, Ordering.ALPHABETICAL]);
    if(retorno && retorno.ok){
      this.players = retorno.players;
    }
  }
  async categories_list(){
    // Torneios antigos podem não ter categoria: cria "Absoluto" para que seja
    // possível cadastrar jogadores (a categoria é obrigatória).
    await this.electronService.ipcRenderer.invoke("controller.categories.ensureDefault", this.tournament_uuid);
    let  retorno = await this.electronService.ipcRenderer.invoke("controller.categories.listFromTournament", this.tournament_uuid);
    if(retorno && retorno.ok){
      this.categories = retorno.categories;

    }
  }


  async get(content,uuid){
    let  retorno = await this.electronService.ipcRenderer.invoke("controller.players.get", uuid);
    if(retorno && retorno.ok){
      this.player = JSON.parse(JSON.stringify(retorno.player));
      this.player_from = JSON.parse(JSON.stringify(retorno.player));

      this.open(content);
    }
  }

  new_player(content){
    this.player = {
      uuid:'',
      start_number:0,
      name:'',
      city: {
        uuid: '',
        name:''
      },
      club: {
        uuid: '',
        name:''
      },
      title: null,
      federation: null,
      sex: null,
      // Com uma única categoria (ex.: "Absoluto"), ela já vem selecionada.
      category_uuid: (this.categories.length === 1) ? this.categories[0].uuid : ''
    };

    this.open(content);
  }

	open(content) {
		this.modalService.open(content, { ariaLabelledBy: 'modal-basic-title' }).result.then(
			(result) => {
			},
			(reason) => {
			},
		);
	}

  async save(){
    let is_new = !this.player.uuid;
    let retorno;
    try {
      if(is_new){
        retorno = await this.electronService.ipcRenderer.invoke("controller.players.create", this.tournament_uuid, this.player);
      }else{
        retorno = await this.electronService.ipcRenderer.invoke("controller.players.update", this.player);
      }
    } catch (error) {
      console.error(error);
      retorno = null;
    }

    if(!retorno || retorno.ok !== 1){
      Swal.fire({
        title: 'Erro!',
        text: (retorno && retorno.message) ? retorno.message : 'Não foi possível salvar o jogador.',
        icon: 'error',
        confirmButtonText: 'Fechar'
      });
      return;
    }

    Swal.fire({
      title: 'Sucesso!',
      text: (is_new) ? 'Jogador inserido com sucesso!' : 'Jogador editado com sucesso!',
      icon: 'success',
      confirmButtonText: 'Fechar',
      toast: true,
      position: 'top-right',
      timer: 3000,
      timerProgressBar: true,
    });

    // null (sem categoria vindo do banco) e '' (opção "Sem categoria") são a mesma coisa.
    if(!is_new && (this.player.category_uuid || null) !== (this.player_from.category_uuid || null)){
      this.updateStandings();
    }

    this.list();
    this.modalService.dismissAll();
  }

  playerRoundEnabled(round_number){
    if(round_number){
      if(!this.player.rounds_out){
        this.player.rounds_out = [];
      }
      if(this.player.rounds_out[round_number]){
        if(this.player.rounds_out[round_number].status){
          return true;
        }else{
          return false;
        }
      }else{
        this.player.rounds_out[round_number] = {
          status: true,
          points: 0
        };
        return true;
      }
    }
  }
  playerRoundPoints(round_number){
    if(round_number){
      if(!this.player.rounds_out){
        this.player.rounds_out = [];
      }
      if(this.player.rounds_out[round_number]){
        if(this.player.rounds_out[round_number].points){
          return this.player.rounds_out[round_number].points;
        }else{
          this.player.rounds_out[round_number].points = 0;
        }
      }else{
        this.player.rounds_out[round_number].points = 0;
        return this.player.rounds_out[round_number].points;
      }
    }
  }

  titles = ['GM', 'IM', 'FM', 'CM', 'WGM', 'WIM', 'WFM', 'WCM'];

  // Bye pedido nas últimas rodadas: vale 0 ponto pelo regulamento do torneio.
  byeBlocked(round_number): boolean {
    let last = Number(this.tournament?.requested_bye_last_rounds) || 0;
    return last > 0 && Number(round_number) > Number(this.tournament.rounds_number) - last;
  }

  // Pontos sugeridos ao marcar uma rodada sem jogar (bye pedido).
  private defaultByePoints(round_number): number {
    if(this.byeBlocked(round_number)) return 0;
    let points = Number(this.tournament?.requested_bye_points);
    return Number.isFinite(points) ? points : 0;
  }

  requestedByeRules(): string {
    let points = Number(this.tournament?.requested_bye_points) || 0;
    let text = 'Rodada desmarcada = bye pedido (o jogador não é emparceirado). Vale '.concat(points === 0.5 ? '½ ponto' : String(points).concat(' ponto')).concat(' por padrão');
    let max = Number(this.tournament?.requested_bye_max) || 0;
    let last = Number(this.tournament?.requested_bye_last_rounds) || 0;
    if(max > 0) text = text.concat('; no máximo ').concat(String(max)).concat(max === 1 ? ' bye com pontos' : ' byes com pontos').concat(' por jogador');
    if(last > 0) text = text.concat('; nas ').concat(String(last)).concat(last === 1 ? ' última rodada' : ' últimas rodadas').concat(' vale 0 ponto');
    return text.concat('.');
  }

  async changePlayerRoundEnabled(round_number){
    if(round_number){
      if(!this.player.rounds_out){
        this.player.rounds_out = [];
      }
      if(this.player.rounds_out[round_number]){
        this.player.rounds_out[round_number].status = !this.player.rounds_out[round_number].status;
        // Ao desmarcar a rodada, sugere os pontos do regulamento do torneio.
        if(!this.player.rounds_out[round_number].status){
          this.player.rounds_out[round_number].points = this.defaultByePoints(round_number);
        }
      }else{
        this.player.rounds_out[round_number] = {
          status: false,
          points: this.defaultByePoints(round_number)
        };
      }
      return true;
    }
  }
  async changePlayerRoundPoints(round_number,value){
    if(round_number){
      if(!this.player.rounds_out){
        this.player.rounds_out = [];
      }
      if(this.player.rounds_out[round_number]){
        this.player.rounds_out[round_number].points = value;
      }else{
        this.player.rounds_out[round_number] = {
          status: false,
          points: value
        };
      }
      return true;
    }
  }


  async updateStandings(){
    let first_round_request = await this.electronService.ipcRenderer.invoke("controller.rounds.getByNumber",this.tournament.uuid,1);
    if(first_round_request.ok === 1){
      await this.electronService.ipcRenderer.invoke("controller.rounds.updateStandings",first_round_request.round.uuid);
    }
  }

  // Os números iniciais só podem ser refeitos antes da 1ª rodada.
  canReorder(): boolean {
    return (Number(this.last_round_number) || 0) === 0;
  }

  // "Retirar" só faz sentido no suíço, depois da 1ª rodada e enquanto houver
  // rodadas a emparceirar.
  canWithdraw(): boolean {
    let last = Number(this.last_round_number) || 0;
    return !!this.tournament && this.tournament.tournament_type === 'SWISS'
      && last > 0 && last < Number(this.tournament.rounds_number);
  }

  showWithdrawModal(player){
    let from = (Number(this.last_round_number) || 0) + 1;
    let to = Number(this.tournament.rounds_number);
    let rounds = (from === to) ? "da rodada ".concat(String(from)) : "das rodadas ".concat(String(from)).concat(" a ").concat(String(to));
    Swal.fire({
      title: 'Retirar do torneio',
      html: "Retirar o jogador '".concat(player.name).concat(" (No. ").concat(player.start_number).concat(")' ")
        .concat(rounds).concat("?<br><br>Ele não será mais emparceirado e recebe 0 ponto nessas rodadas. ")
        .concat("Os resultados já lançados e os pontos dos adversários não mudam, e ele continua na classificação.<br><br>")
        .concat("Para desfazer, edite o jogador e marque de novo as rodadas em \"Rodadas Habilitadas para Este Jogador\"."),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Retirar',
      cancelButtonText: 'Cancelar'
    })
    .then((result) => {
      if (result.isConfirmed) {
        this.withdraw(player.uuid);
      }
    })
  }
  async withdraw(uuid){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.players.withdraw", uuid);
    if(retorno.ok === 1){
      Swal.fire({
        title: 'Sucesso!',
        text: 'Jogador retirado das próximas rodadas.',
        icon: 'success',
        confirmButtonText: 'Fechar',
        toast: true,
        position: 'top-right',
        timer: 3000,
        timerProgressBar: true,
      });
      this.list();
    }else{
      Swal.fire({
        title: 'Erro!',
        text: retorno.message,
        icon: 'error',
        confirmButtonText: 'Fechar'
      });
    }
  }

  showRemoveModal(player){
    Swal.fire({
      title: 'Confirmação',
      html: "Deseja realmente remover o jogador '".concat(player.name).concat(" (No. ").concat(player.start_number).concat(")'?"),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Sim',
      cancelButtonText: 'Não'
    })
    .then((result) => {
      if (result.isConfirmed) {
        this.remove(player.uuid);
      }
    })
  }
  async remove(uuid){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.players.remove", uuid);
    if(retorno.ok === 1){
      Swal.fire({
        title: 'Sucesso!',
        text: 'Jogador removido com sucesso!',
        icon: 'success',
        confirmButtonText: 'Fechar',
        toast: true,
        position: 'top-right',
        timer: 3000,
        timerProgressBar: true,
      });
      this.list();
    }else{
      Swal.fire({
        title: 'Erro!',
        text: retorno.message,
        icon: 'error',
        confirmButtonText: 'Fechar'
      });
    }
  }


  async reorderPlayers(){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.players.reorderPlayers", this.tournament_uuid);
    if(retorno && retorno.ok){
      this.list();


      Swal.fire({
        title: 'Sucesso!',
        text: 'Jogadores reordenados com sucesso!',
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
        text: (retorno && retorno.message) ? retorno.message : 'Não foi possível reordenar os jogadores.',
        icon: 'error',
        confirmButtonText: 'Fechar'
      });
    }
  }


  counter(i: number,with_zero = true) {
    if(!with_zero){
      return new Array(i);
    }
    return new Array(i+1);
  }


  /*
   *
   *
   * PRINT
   *
   *
   */


  async printReport() {
    this.is_requesting_emmiter.emit(true);

    await this.electronService.ipcRenderer.invoke("controller.players.generateReport", this.tournament_uuid);

    this.is_requesting_emmiter.emit(false);
  }

}
