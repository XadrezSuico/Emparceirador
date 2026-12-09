import { Category } from './../../../../../../_interfaces/category';
import { Tournament } from './../../../../../../_interfaces/tournament';
import { Component, Input, OnInit, OnChanges, SimpleChanges, EventEmitter, Output, ChangeDetectionStrategy } from '@angular/core';
import { ElectronService } from '../../../../../../../app/core/services';

import Swal from 'sweetalert2';

@Component({
    selector: 'app-results-tournament',
    templateUrl: './results-tournament.component.html',
    styleUrls: ['./results-tournament.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ResultsTournamentComponent implements OnInit, OnChanges {

  @Input()
  tournament:Tournament;

  internal_tournament:Tournament;

  @Input()
  selected_round_number:number = 0;

  @Output()
  is_requesting_emmiter = new EventEmitter<boolean>();

  categories:Array<Category> = [];

  category_index_selected = 0;

  standings = [];

  tiebreaks = [];

  is_requesting = false;

  constructor(
    private electronService: ElectronService,
  ) { }

  ngOnInit() {
    if(!this.is_requesting){
      this.get();
    }
  }
  ngOnChanges(changes: SimpleChanges): void {
    if(!this.is_requesting){
      this.get();
    }
  }

  async get(){
    this.is_requesting = true;
    this.is_requesting_emmiter.emit(true);
    let tournament_request = await this.electronService.ipcRenderer.invoke("controller.tournaments.get", this.tournament.uuid);
    if(tournament_request.ok === 1){
      this.internal_tournament = tournament_request.tournament;



      this.categories = [];

      this.categories[this.categories.length] = {
        uuid:"ALL",
        name:"Geral"
      };

      if(this.internal_tournament.categories){
        for(let category of this.internal_tournament.categories){
          this.categories[this.categories.length] = category;
        }
      }

      await this.getTiebreaks();

      let tournament_update_standings_request = await this.electronService.ipcRenderer.invoke("controller.rounds.updateStandingsFromTournament", this.tournament.uuid, this.selected_round_number, this.selected_round_number);
      if(tournament_update_standings_request.ok === 1){
        await this.getStandings();
      }else{
        Swal.fire({
          title: 'Erro!',
          text: tournament_update_standings_request.message,
          icon: 'error',
          confirmButtonText: 'Fechar'
        });
      }
    }
    this.is_requesting_emmiter.emit(false);
    this.is_requesting = false;
  }


  async onCategoryChange(){
    await this.getStandings();
  }

  async getStandings(){
    if(this.internal_tournament){
      let category = this.categories[this.category_index_selected];
      if(category.uuid === "ALL"){
        if(this.selected_round_number > 0){
          let retorno = await this.electronService.ipcRenderer.invoke("controller.standings.listFromRoundNumber", this.internal_tournament.uuid, this.selected_round_number);
          if(retorno.ok){
            this.standings = retorno.standings;
          }
        }else{
          this.standings = [];
        }
      }else{
        if(this.selected_round_number > 0){
          let retorno = await this.electronService.ipcRenderer.invoke("controller.standings.listFromCategoryAndRoundNumber", this.internal_tournament.uuid, category.uuid, this.selected_round_number);
          if(retorno.ok){
            this.standings = retorno.standings;
          }
        }else{
          this.standings = [];
        }
      }
    }
  }

  async getTiebreaks(){
    if(this.internal_tournament){
      let retorno = await this.electronService.ipcRenderer.invoke("controller.tiebreaks.getFromList", this.internal_tournament.tiebreaks);
      if(retorno.ok){
        this.tiebreaks = retorno.tiebreaks;
      }
    }
  }


  /*
   *
   *
   * PRINT
   *
   *
   */


  async printCrosstable() {
    this.is_requesting_emmiter.emit(true);
    try {
      await this.electronService.ipcRenderer.invoke("controller.standings.generateCrosstableReport", this.internal_tournament.uuid, this.selected_round_number);
    } finally {
      this.is_requesting_emmiter.emit(false);
    }
  }

  // Arquivo TRF da FIDE até a rodada selecionada. Os dados do cabeçalho que o
  // sistema não guarda (federação, árbitros) são pedidos aqui e lembrados no
  // computador para a próxima exportação.
  async exportTrf() {
    const saved = JSON.parse(localStorage.getItem('trf_options') || '{}');
    const escape = (v) => String(v || '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const form = await Swal.fire({
      title: 'Exportar TRF (FIDE)',
      html:
        '<p style="font-size:0.9em">Resultados até a rodada ' + this.selected_round_number + '. Os campos abaixo vão no cabeçalho do arquivo (podem ficar em branco).</p>' +
        '<input id="trf_federation" class="swal2-input" maxlength="3" placeholder="Federação (ex.: BRA)" value="' + escape(saved.federation) + '">' +
        '<input id="trf_city" class="swal2-input" placeholder="Cidade (padrão: local do evento)" value="' + escape(saved.city) + '">' +
        '<input id="trf_chief" class="swal2-input" placeholder="Árbitro principal" value="' + escape(saved.chief_arbiter) + '">' +
        '<input id="trf_deputy" class="swal2-input" placeholder="Árbitro adjunto" value="' + escape(saved.deputy_arbiter) + '">',
      showCancelButton: true,
      confirmButtonText: 'Salvar arquivo',
      cancelButtonText: 'Cancelar',
      focusConfirm: false,
      preConfirm: () => ({
        federation: (document.getElementById('trf_federation') as HTMLInputElement).value.trim().toUpperCase(),
        city: (document.getElementById('trf_city') as HTMLInputElement).value.trim(),
        chief_arbiter: (document.getElementById('trf_chief') as HTMLInputElement).value.trim(),
        deputy_arbiter: (document.getElementById('trf_deputy') as HTMLInputElement).value.trim(),
      }),
    });
    if (!form.isConfirmed) return;
    localStorage.setItem('trf_options', JSON.stringify(form.value));
    this.is_requesting_emmiter.emit(true);
    let result;
    try {
      result = await this.electronService.ipcRenderer.invoke("controller.standings.exportTrf", this.internal_tournament.uuid, this.selected_round_number, form.value);
    } finally {
      this.is_requesting_emmiter.emit(false);
    }
    if (result && result.ok === 1) {
      Swal.fire({ title: 'Arquivo salvo', text: result.file_path, icon: 'success' });
    } else if (result && !result.canceled) {
      Swal.fire({ title: 'Erro', text: result.message || 'Não foi possível exportar o TRF.', icon: 'error' });
    }
  }

  // Relatório completo até a rodada selecionada, em planilha do Excel (uma aba
  // por tabela) ou página HTML.
  async exportReport(format: 'xlsx' | 'html') {
    this.is_requesting_emmiter.emit(true);
    let result;
    try {
      result = await this.electronService.ipcRenderer.invoke("controller.standings.exportReport", this.internal_tournament.uuid, this.selected_round_number, format);
    } finally {
      this.is_requesting_emmiter.emit(false);
    }
    if (result && result.ok === 1) {
      Swal.fire({ title: 'Arquivo salvo', text: result.file_path, icon: 'success' });
    } else if (result && !result.canceled) {
      Swal.fire({ title: 'Erro', text: result.message || 'Não foi possível exportar.', icon: 'error' });
    }
  }

  async printPrizes() {
    this.is_requesting_emmiter.emit(true);
    try {
      await this.electronService.ipcRenderer.invoke("controller.standings.generatePrizesReport", this.internal_tournament.uuid, this.selected_round_number);
    } finally {
      this.is_requesting_emmiter.emit(false);
    }
  }

  async printReport() {
    this.is_requesting_emmiter.emit(true);

    await this.electronService.ipcRenderer.invoke("controller.standings.generateReport", this.internal_tournament.uuid, this.selected_round_number, this.categories[this.category_index_selected].uuid);


    this.is_requesting_emmiter.emit(false);
  }

}
