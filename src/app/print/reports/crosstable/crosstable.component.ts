import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ElectronService } from '../../../core/services';

// Relatório da tabela cruzada (ver app/helpers/crosstable.helper.js).
@Component({
    selector: 'app-crosstable',
    templateUrl: './crosstable.component.html',
    styleUrls: ['./crosstable.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class CrosstableComponent {

  tournament_uuid: string;
  round_uuid: string;
  tournament;
  round;
  table;
  tiebreaks = [];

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
    let tiebreaks_request = await this.electronService.ipcRenderer.invoke("controller.tiebreaks.getFromList", this.tournament.tiebreaks);
    if(tiebreaks_request.ok) this.tiebreaks = tiebreaks_request.tiebreaks;
    let table_request = await this.electronService.ipcRenderer.invoke("controller.standings.crosstable", this.tournament.uuid, this.round.number);
    if(table_request.ok === 1) this.table = table_request.crosstable;
  }

  isFinal(): boolean {
    return this.tournament?.tournament_type === 'SCHURING' || Number(this.round?.number) === Number(this.tournament?.rounds_number);
  }
}
