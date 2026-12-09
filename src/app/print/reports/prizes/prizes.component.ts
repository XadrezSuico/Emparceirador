import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ElectronService } from '../../../core/services';

// Relatório da premiação (ver app/helpers/prize.helper.js).
@Component({
    selector: 'app-prizes',
    templateUrl: './prizes.component.html',
    styleUrls: ['./prizes.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PrizesComponent {

  tournament_uuid: string;
  round_uuid: string;
  tournament;
  round;
  prizes;

  constructor(
    private electronService: ElectronService,
    private route: ActivatedRoute,
  ) {
    this.tournament_uuid = this.route.snapshot.paramMap.get('tournament_uuid');
    this.round_uuid = this.route.snapshot.paramMap.get('round_uuid');
    this.get();
  }

  async get(){
    let tournament_request = await this.electronService.ipcRenderer.invoke("controller.tournaments.get", this.tournament_uuid);
    if(tournament_request.ok !== 1) return;
    this.tournament = tournament_request.tournament;
    let round_request = await this.electronService.ipcRenderer.invoke("controller.rounds.get", this.round_uuid);
    if(round_request.ok !== 1) return;
    this.round = round_request.round;
    let prizes_request = await this.electronService.ipcRenderer.invoke("controller.standings.prizes", this.tournament.uuid, this.round.number);
    if(prizes_request.ok === 1) this.prizes = prizes_request.prizes;
  }

  isFinal(): boolean {
    return this.tournament?.tournament_type === 'SCHURING' || Number(this.round?.number) === Number(this.tournament?.rounds_number);
  }

  hasTies(): boolean {
    if (!this.prizes) return false;
    return this.prizes.general.some((w) => w.tied) || this.prizes.categories.some((c) => c.winners.some((w) => w.tied));
  }
}
