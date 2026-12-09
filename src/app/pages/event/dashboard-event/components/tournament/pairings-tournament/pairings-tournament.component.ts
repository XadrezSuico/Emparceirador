import { Tournament } from './../../../../../../_interfaces/tournament';
import { ChangeDetectorRef, Component, EventEmitter, HostListener, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Observable, Subscription, throwIfEmpty } from 'rxjs';
import { ElectronService } from '../../../../../../core/services';
import { Pairing } from '../../../../../../_interfaces/pairing';

import Swal from 'sweetalert2';
import { TournamentType } from '../../../../../../_interfaces/_enums/_tournament_type';
import { faCheck, faTimes } from '@fortawesome/free-solid-svg-icons';

@Component({
    selector: 'app-pairings-tournament',
    templateUrl: './pairings-tournament.component.html',
    styleUrls: ['./pairings-tournament.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PairingsTournamentComponent implements OnInit, OnDestroy, OnChanges {

  faCheck = faCheck;
  faTimes = faTimes;
  @Input()
  tournament_uuid;

  @Output()
  new_round_emitter = new EventEmitter<string>();

  @Output()
  result_change_emitter = new EventEmitter<void>();

  @Output()
  is_requesting_emmiter = new EventEmitter<boolean>();



  constructor(
    private electronService: ElectronService,
    private modalService: NgbModal,
    private ref: ChangeDetectorRef
  ) { }

  @Input()
  tournament:Tournament;

  @Input()
  last_round_number:number = 0;

  @Input()
  selected_round_number:number = 0;

  selected_round_status = {
    can_pairing: false,
    can_unpair: false,
    message: "-"
  }

  pairings:Array<Pairing> = [];

  ngOnInit() {
    this.statusSelectedRound();
  }


  ngOnDestroy() {

  }
  ngOnChanges(changes: SimpleChanges): void {
    this.statusSelectedRound();

    this.getPairings();
  }

  async generateRound(){
    this.is_requesting_emmiter.emit(true);
    try {
      let  retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.generateRound", this.tournament_uuid);
      if(retorno && retorno.ok === 1){
        this.new_round_emitter.emit(retorno.data.uuid);

        this.last_round_number = retorno.data.number;

        await this.getPairings();

        if(retorno.info && !retorno.warning){
          Swal.fire({
            title: 'Rodada emparceirada',
            text: retorno.info,
            icon: 'info',
            confirmButtonText: 'Fechar'
          });
          return;
        }

        if(retorno.warning){
          // A rodada foi emparceirada, mas não pelo Sistema Holandês da FIDE: o árbitro precisa saber.
          Swal.fire({
            title: 'Rodada emparceirada, com aviso',
            text: (retorno.info) ? retorno.info.concat(" ").concat(retorno.warning) : retorno.warning,
            icon: 'warning',
            confirmButtonText: 'Entendi'
          });
          return;
        }

        Swal.fire({
          title: 'Sucesso!',
          text: (this.tournament.tournament_type === TournamentType.SWISS) ? 'Rodada emparceirada com sucesso!' : 'Torneio emparceirado com sucesso!',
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
            text: (retorno && retorno.message) ? retorno.message : 'Não foi possível emparceirar a rodada.',
            icon: 'error',
            confirmButtonText: 'Fechar'
        });
      }
    } catch (error) {
      console.error(error);
      Swal.fire({
          title: 'Erro!',
          text: 'Erro inesperado ao emparceirar a rodada.',
          icon: 'error',
          confirmButtonText: 'Fechar'
      });
    } finally {
      // Sem o finally, qualquer exceção deixava a tela carregando para sempre.
      this.is_requesting_emmiter.emit(false);
    }
  }

  showUnpairRoundModal(){
    if(this.tournament.tournament_type === TournamentType.SWISS){
      Swal.fire({
        title: 'Confirmação',
        html: "Deseja realmente desemparceirar esta rodada?",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Sim',
        cancelButtonText: 'Não'
      })
      .then((result) => {
        if (result.isConfirmed) {
          this.unPairRound();
        }
      })
    }else{
      Swal.fire({
        title: 'Confirmação',
        html: "Como se trata de um torneio no sistema Schüring/Round-robin/Todos-contra-todos é apenas possível desemparceirar todas as rodadas. Deseja realmente fazer isso?",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Sim',
        cancelButtonText: 'Não'
      })
      .then((result) => {
        if (result.isConfirmed) {
          this.unPairRound();
        }
      })
    }
  }

  async unPairRound(){
    this.is_requesting_emmiter.emit(true);
    let  retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.unPairRound", this.tournament_uuid, this.last_round_number);
    if(retorno.ok === 1){
      let retorno_round = await this.electronService.ipcRenderer.invoke("controller.rounds.getLastRound", this.tournament_uuid);
      if(retorno_round.ok === 1){
        this.new_round_emitter.emit(retorno_round.round.uuid);

        this.last_round_number = retorno_round.round.number;
        this.selected_round_number = this.last_round_number;

        await this.getPairings();
      }else{
        this.new_round_emitter.emit(String(0));

        this.last_round_number = 0;
        this.selected_round_number = this.last_round_number;

        await this.getPairings();
      }

      if(this.tournament.tournament_type === TournamentType.SWISS){
        Swal.fire({
          title: 'Sucesso!',
          text: 'Rodada desemparceirada com sucesso!',
          icon: 'success',
          confirmButtonText: 'Fechar',
          toast: true,
          position: 'top-right',
          timer: 3000,
          timerProgressBar: true,
        });
      }else{
        Swal.fire({
          title: 'Sucesso!',
          text: 'Torneio desemparceirado com sucesso!',
          icon: 'success',
          confirmButtonText: 'Fechar',
          toast: true,
          position: 'top-right',
          timer: 3000,
          timerProgressBar: true,
        });
      }
    }else{
      Swal.fire({
          title: 'Erro!',
          text: retorno.message,
          icon: 'error',
          confirmButtonText: 'Fechar'
      });
    }
    this.is_requesting_emmiter.emit(false);
  }

  // newRoundEvent(round_number:number){
  //   this.last_round_number = Number(round_number);
  //   this.ref.markForCheck();
  // }

  // roundChangedEvent(round_number:number){
  //   this.selected_round_number = Number(round_number);
  //   this.ref.markForCheck();
  // }

  async canGenerateNewRound(){
    return this.selected_round_status.can_pairing;
  }

  async statusSelectedRound(){
    if(this.tournament.tournament_type === TournamentType.SWISS){
      if(Number(this.selected_round_number) === Number(this.last_round_number)){
        if(Number(this.last_round_number) === 0){
          this.selected_round_status = {
            can_pairing: true,
            can_unpair: false,
            message: "Torneio apto para primeiro emparceiramento"
          }
        }else if(Number(this.tournament.rounds_number) === this.last_round_number){
          this.selected_round_status = {
            can_pairing: false,
            can_unpair: true,
            message: "Última rodada - Não é mais possível efetuar emparceiramentos."
          }
        }else{
          let  retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.canGenerateNewRound", this.tournament_uuid);
          if(retorno.ok){
            if(retorno.result){
              this.selected_round_status = {
                can_pairing: true,
                can_unpair: true,
                message: "Apto para emparceiramento"
              }
            }else{
              this.selected_round_status = {
                can_pairing: false,
                can_unpair: true,
                message: retorno.message
              }
            }
          }else{
            this.selected_round_status = {
              can_pairing: false,
              can_unpair: true,
              message: "-"
            }
          }
        }
      }else{
        this.selected_round_status = {
          can_pairing: false,
          can_unpair: false,
          message: "A rodada não é a mais atual - Altere para a rodada mais atual para que seja possível emparceirar."
        }
      }
    }else{
      if(Number(this.last_round_number) === 0){
        this.selected_round_status = {
          can_pairing: true,
          can_unpair: false,
          message: "Torneio apto para emparceiramento"
        }
      }else{
        this.selected_round_status = {
          can_pairing: false,
          can_unpair: true,
          message: "Torneio em andamento"
        }
      }
    }
  }

  async getPairings(){
    this.row_selected = -1;
    this.pairings = [];

    if(this.selected_round_number > 0){
      let retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.getByNumber", this.tournament_uuid, this.selected_round_number);
      if(retorno.ok === 1){
        let round = retorno.round;
        let result_pairings = await this.electronService.ipcRenderer.invoke("controller.pairings.listByRound", round.uuid);
        if(result_pairings.ok === 1){
          this.pairings = result_pairings.pairings;

        }else{
          Swal.fire({
              title: 'Erro!',
              text: result_pairings.message,
              icon: 'error',
              confirmButtonText: 'Fechar'
          });
        }
      }else{
        Swal.fire({
            title: 'Erro!',
            text: retorno.message,
            icon: 'error',
            confirmButtonText: 'Fechar'
        });
      }
    }else{
      this.pairings = [];
    }
  }

  getPairingResult(pairing){
    if(pairing.have_result){
      if(pairing.is_bye){
        return "".concat(String(pairing.player_a_result)).concat("");
      }
      if(pairing.player_a_result || pairing.player_b_result){
        if(pairing.player_a_result && pairing.player_b_wo){
          return "+ | -";
        }
        if(pairing.player_b_result && pairing.player_a_wo){
          return "- | +";
        }
        return "".concat(String(pairing.player_a_result)).concat(" | ").concat(String(pairing.player_b_result));
      }else if(pairing.player_a_wo && pairing.player_b_wo){
        return "- | -"
      }else{
        return "".concat(String(pairing.player_a_result)).concat(" | ").concat(String(pairing.player_b_result));
      }
    }
    return "|";
  }



  row_selected = -1;

  selectRow(number){
    if(this.row_selected !== number && number < this.pairings.length){
      this.row_selected = number;
    }
  }

  // Rodada já seguida de outra emparceirada: a seguinte foi feita com as
  // pontuações de agora. Mudar um resultado aqui muda a classificação, mas não
  // refaz o emparceiramento seguinte. Pergunta uma vez por rodada selecionada.
  private past_round_confirmed: number = null;

  private async confirmPastRoundChange(): Promise<boolean> {
    let selected = Number(this.selected_round_number);
    let last = Number(this.last_round_number);
    if(!(selected > 0 && selected < last) || this.past_round_confirmed === selected) return true;
    let next = (selected + 1 === last) ? "A rodada ".concat(String(last)).concat(" já foi emparceirada") : "As rodadas ".concat(String(selected + 1)).concat(" a ").concat(String(last)).concat(" já foram emparceiradas");
    let result = await Swal.fire({
      title: 'Alterar resultado de rodada anterior?',
      html: next.concat(" com os resultados atuais desta rodada. A classificação será recalculada, mas os emparceiramentos já feitos <b>não</b> mudam.")
        .concat("<br><br>Se o emparceiramento seguinte depender desta correção, desfaça as rodadas posteriores e emparceire de novo."),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Alterar mesmo assim',
      cancelButtonText: 'Cancelar'
    });
    if(result.isConfirmed) this.past_round_confirmed = selected;
    return result.isConfirmed;
  }

  async setEmptyResult(){
    if(this.row_selected >= 0 && this.row_selected < this.pairings.length){
      if(!this.pairings[this.row_selected].is_bye){
        if(!(await this.confirmPastRoundChange())) return;
        this.pairings[this.row_selected].player_a_result = null;
        this.pairings[this.row_selected].player_b_result = null;
        this.pairings[this.row_selected].player_a_wo = null;
        this.pairings[this.row_selected].player_b_wo = null;
        this.pairings[this.row_selected].have_result = false;

        await this.updateResult(this.pairings[this.row_selected]);
      }
    }
  }

  async setResult(player_a,player_b){
    if(this.row_selected >= 0 && this.row_selected < this.pairings.length){
      if(!this.pairings[this.row_selected].is_bye){
        if(!(await this.confirmPastRoundChange())) return;
        this.pairings[this.row_selected].player_a_result = player_a;
        this.pairings[this.row_selected].player_b_result = player_b;
        this.pairings[this.row_selected].player_a_wo = false;
        this.pairings[this.row_selected].player_b_wo = false;
        this.pairings[this.row_selected].have_result = true;

        if(this.row_selected + 1 < this.pairings.length){
          await this.updateResult(this.pairings[this.row_selected++]);
        }else{
          await this.updateResult(this.pairings[this.row_selected]);
        }
      }
    }
  }
  // Pontos da vitória por W.O. definidos no torneio (padrão 1).
  forfeitWinPoints(): number {
    let points = this.tournament ? this.tournament.forfeit_win_points : null;
    return (points === null || points === undefined) ? 1 : Number(points);
  }

  // player_a/player_b: 1 = vencedor por W.O., 0 = ausente.
  async setResultWO(player_a,player_b){
    if(this.row_selected >= 0 && this.row_selected < this.pairings.length){
      if(!this.pairings[this.row_selected].is_bye){
        if(!(await this.confirmPastRoundChange())) return;
        this.pairings[this.row_selected].player_a_result = (player_a) ? this.forfeitWinPoints() : 0;
        this.pairings[this.row_selected].player_b_result = (player_b) ? this.forfeitWinPoints() : 0;
        this.pairings[this.row_selected].player_a_wo = (player_a) ? false : true;
        this.pairings[this.row_selected].player_b_wo = (player_b) ? false : true;
        this.pairings[this.row_selected].have_result = true;

        if(this.row_selected + 1 < this.pairings.length){
          await this.updateResult(this.pairings[this.row_selected++]);
        }else{
          await this.updateResult(this.pairings[this.row_selected]);
        }

      }
    }
  }

  async updateResult(pairing){
    let return_update_result = await this.electronService.ipcRenderer.invoke("controller.pairings.update", pairing, true);
    if(return_update_result.ok === 1){
      this.statusSelectedRound();
      this.result_change_emitter.emit();

      if(this.selected_round_number < this.last_round_number){
        let return_update_standing = await this.electronService.ipcRenderer.invoke("controller.rounds.updateStandingsFromTournament", this.tournament.uuid, this.selected_round_number);
        if(return_update_standing.ok === 1){
          return {ok:1,error:0};
        }
      }else{
        return {ok:1,error:0};
      }
    }else{
      Swal.fire({
          title: 'Erro!',
          text: return_update_result.message,
          icon: 'error',
          confirmButtonText: 'Fechar'
      });
    }
    return return_update_result;
  }


  getPoints(player,round_number){
    if(player){
      for(let standing of player.standings){
        if(standing){
          if(standing.round_number === (round_number-1)){
            return standing.points;
          }
        }
      }
      return 0;
    }
    return -1;
  }

  pointsButtonsEnabled(){
    if(this.row_selected >= 0){
      if(!this.pairings[this.row_selected].is_bye){
        return true;
      }
    }
    return false;
  }


  /*
   *
   * AJUSTE MANUAL DO EMPARCEIRAMENTO (árbitro)
   *
   * Só no suíço e só na rodada mais recente. O backend confere as regras do
   * suíço (revanche, segundo bye, cores) e, se alguma for quebrada, pede
   * confirmação antes de gravar.
   */

  manualAdjustEnabled(){
    if(this.tournament?.tournament_type !== TournamentType.SWISS) return false;
    if(Number(this.selected_round_number) <= 0 || Number(this.selected_round_number) !== Number(this.last_round_number)) return false;
    if(this.row_selected < 0 || this.row_selected >= this.pairings.length) return false;
    return this.pairings[this.row_selected].bye_type !== 'ABSENT';
  }

  // Mesa que pode receber outro jogador: bye do emparceiramento ou partida sem resultado.
  private isSwappable(pairing){
    return pairing.bye_type !== 'ABSENT' && (pairing.is_bye || !pairing.have_result);
  }

  canSwapSelectedPlayers(){
    return this.manualAdjustEnabled() && this.isSwappable(this.pairings[this.row_selected]);
  }

  private escapeHtml(text){
    return String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  private seatLabel(pairing, side){
    let player = (side === 'a') ? pairing.player_a : pairing.player_b;
    let name = (player) ? player.name : '';
    if(pairing.is_bye) return 'Bye — '.concat(name);
    return 'Mesa '.concat(String(pairing.number)).concat(' — ').concat(name).concat((side === 'a') ? ' (Brancas)' : ' (Negras)');
  }

  async swapColors(){
    if(!this.manualAdjustEnabled()) return;
    let pairing = this.pairings[this.row_selected];
    if(pairing.is_bye) return;
    await this.adjustPairings({ type: 'SWAP_COLORS', pairing_uuid: pairing.uuid });
  }

  async showSwapPlayersModal(){
    if(!this.canSwapSelectedPlayers()) return;
    let selected = this.pairings[this.row_selected];

    // Lugares que podem entrar na troca: uuid do jogador -> nome e se está de bye.
    let seats = new Map<string, { name: string, is_bye: boolean }>();
    let seat = (pairing, side) => {
      let player = (side === 'a') ? pairing.player_a : pairing.player_b;
      let uuid = (side === 'a') ? pairing.player_a_uuid : pairing.player_b_uuid;
      seats.set(uuid, { name: (player) ? player.name : '', is_bye: !!pairing.is_bye });
      return { uuid: uuid, label: this.seatLabel(pairing, side) };
    };

    let own = [seat(selected, 'a')];
    if(!selected.is_bye && selected.player_b_uuid) own.push(seat(selected, 'b'));

    let others = [];
    for(let pairing of this.pairings){
      if(pairing === selected || !this.isSwappable(pairing)) continue;
      others.push(seat(pairing, 'a'));
      if(!pairing.is_bye && pairing.player_b_uuid) others.push(seat(pairing, 'b'));
    }
    if(others.length === 0){
      Swal.fire({ title: 'Trocar jogador', text: 'Não há outra mesa sem resultado para fazer a troca.', icon: 'info', confirmButtonText: 'Fechar' });
      return;
    }

    // Quem vai para o lugar do bye: o escolhido na outra lista, se este jogador
    // está de bye; este jogador, se o outro está de bye; ninguém nos demais casos.
    let goingToBye = (x: string, y: string) => {
      if(seats.get(x)?.is_bye) return y;
      if(seats.get(y)?.is_bye) return x;
      return null;
    };
    let value = (id: string) => (document.getElementById(id) as HTMLSelectElement).value;

    let options = (list) => list.map((item) => '<option value="'.concat(this.escapeHtml(item.uuid)).concat('">').concat(this.escapeHtml(item.label)).concat('</option>')).join('');
    let bye_points = this.byePoints();
    let result = await Swal.fire({
      title: 'Trocar jogador',
      html: '<div class="text-start">'
        .concat('<label class="form-label" for="swap-player-x">Jogador desta mesa</label>')
        .concat('<select id="swap-player-x" class="form-select mb-3">').concat(options(own)).concat('</select>')
        .concat('<label class="form-label" for="swap-player-y">Trocar de lugar com</label>')
        .concat('<select id="swap-player-y" class="form-select">').concat(options(others)).concat('</select>')
        .concat('<div id="swap-bye-box" class="mt-3" style="display:none">')
        .concat('<label class="form-label" for="swap-bye-outcome"><b id="swap-bye-name"></b> vai para o lugar do bye e fica</label>')
        .concat('<select id="swap-bye-outcome" class="form-select">')
        .concat('<option value="PAB">De bye (recebe ').concat(String(bye_points)).concat(' ponto(s))</option>')
        .concat('<option value="ABSENT">Ausente (0 ponto): não compareceu</option>')
        .concat('</select>')
        .concat('<small class="text-muted">Use "Ausente" para o jogador que não veio: o adversário dele joga com quem estava de bye.</small>')
        .concat('</div>')
        .concat('</div>'),
      showCancelButton: true,
      confirmButtonText: 'Trocar',
      cancelButtonText: 'Cancelar',
      focusConfirm: false,
      didOpen: () => {
        let refresh = () => {
          let uuid = goingToBye(value('swap-player-x'), value('swap-player-y'));
          document.getElementById('swap-bye-box').style.display = (uuid) ? 'block' : 'none';
          document.getElementById('swap-bye-name').textContent = (uuid) ? seats.get(uuid).name : '';
        };
        document.getElementById('swap-player-x').addEventListener('change', refresh);
        document.getElementById('swap-player-y').addEventListener('change', refresh);
        refresh();
      },
      preConfirm: () => ({
        x: value('swap-player-x'),
        y: value('swap-player-y'),
        outcome: goingToBye(value('swap-player-x'), value('swap-player-y')) ? value('swap-bye-outcome') : 'PAB',
      }),
    });
    if(result.isConfirmed && result.value){
      await this.adjustPairings({ type: 'SWAP_PLAYERS', player_x_uuid: result.value.x, player_y_uuid: result.value.y, bye_outcome: result.value.outcome });
    }
  }

  // Pontos do bye do emparceiramento definidos no torneio (padrão 1).
  byePoints(): number {
    let points = this.tournament ? this.tournament.bye_points : null;
    return (points === null || points === undefined) ? 1 : Number(points);
  }

  async adjustPairings(action, confirm = false){
    let row = this.row_selected;
    this.is_requesting_emmiter.emit(true);
    let retorno;
    try {
      retorno = await this.electronService.ipcRenderer.invoke("controller.rounds.adjustPairings", this.tournament_uuid, this.last_round_number, action, confirm);
    } catch (error) {
      console.error(error);
      retorno = { ok: 0, message: 'Erro inesperado ao ajustar o emparceiramento.' };
    } finally {
      this.is_requesting_emmiter.emit(false);
    }

    if(retorno && retorno.needs_confirmation){
      let list = (retorno.warnings || []).map((w) => '<li>'.concat(this.escapeHtml(w)).concat('</li>')).join('');
      let answer = await Swal.fire({
        title: 'Regras do suíço',
        html: '<div class="text-start">Este ajuste quebra regras do sistema suíço:<ul class="mt-2">'.concat(list)
          .concat('</ul>Gravar mesmo assim? (decisão do árbitro)</div>'),
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#d33',
        confirmButtonText: 'Gravar mesmo assim',
        cancelButtonText: 'Cancelar',
      });
      if(answer.isConfirmed) await this.adjustPairings(action, true);
      return;
    }

    if(retorno && retorno.ok === 1){
      await this.getPairings();
      if(row >= 0 && row < this.pairings.length) this.row_selected = row;
      this.statusSelectedRound();
      this.result_change_emitter.emit();
      Swal.fire({
        title: 'Sucesso!',
        text: 'Emparceiramento ajustado.',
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
        text: (retorno && retorno.message) ? retorno.message : 'Não foi possível ajustar o emparceiramento.',
        icon: 'error',
        confirmButtonText: 'Fechar'
      });
    }
  }

  @HostListener('document:keypress', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent) {
    if(this.pointsButtonsEnabled()){
      switch(event.key){
        case "0":
          this.setEmptyResult();
          return false;
          break;
        case "1":
          this.setResult(1,0);
          return false;
          break;
        case "2":
          this.setResult(0.5,0.5);
          return false;
          break;
        case "3":
          this.setResult(0,1);
          return false;
          break;
        case "4":
          this.setResultWO(1,0);
          return false;
          break;
        case "5":
          this.setResultWO(0,1);
          return false;
          break;
        case "6":
          this.setResultWO(0,0);
          return false;
          break;
        case "7":
          this.setResult(0,0);
          return false;
          break;
      }
    }


    return true;
  }
  @HostListener('document:keydown', ['$event'])
  handleKeyboardDownEvent(event: KeyboardEvent) {
    switch(event.key){
      case "ArrowUp":
        if(this.row_selected > 0){
          this.row_selected--;
          return false;
        }
        break;
      case "ArrowDown":
        if(this.row_selected + 1 < this.pairings.length){
          this.row_selected++;
          return false;
        }
        break;
    }
    return true;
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

    await this.electronService.ipcRenderer.invoke("controller.pairings.generateReport", this.tournament_uuid, this.selected_round_number);

    this.is_requesting_emmiter.emit(false);
  }
}
