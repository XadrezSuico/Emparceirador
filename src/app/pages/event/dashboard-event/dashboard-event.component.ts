import { Tournament } from './../../../_interfaces/tournament';
import { AfterViewInit, Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ElectronService } from '../../../core/services';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { faChevronDown, faChevronUp, faSyncAlt } from '@fortawesome/free-solid-svg-icons';
import Swal from 'sweetalert2';
import { todayBr } from '../../../shared/today-br';

// Dados do evento abertos ou recolhidos: lembrado neste computador.
const EVENT_DETAILS_KEY = 'dashboard_event_details_open';

@Component({
    selector: 'app-dashboard-event',
    templateUrl: './dashboard-event.component.html',
    styleUrls: ['./dashboard-event.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class DashboardEventComponent implements OnInit, AfterViewInit {

  faSyncAlt = faSyncAlt;
  faChevronDown = faChevronDown;
  faChevronUp = faChevronUp;

  show_event_details: boolean = localStorage.getItem(EVENT_DETAILS_KEY) === '1';

  is_requesting:boolean = false;

  event_uuid;
  event;
  edit_event;

  tournaments:Array<Tournament> = [];
  constructor(
    private electronService: ElectronService,
    private route: ActivatedRoute,
    private modalService: NgbModal
  ) {
  }

  ngOnInit() {
    this.event_uuid = this.route.snapshot.paramMap.get('uuid');
  }
  ngAfterViewInit(): void {
    this.getEvent();
  }
  requestingChange(is_requesting:boolean){
    this.is_requesting = is_requesting;
  }

  async getEvent(){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.events.get",this.event_uuid);
    if(retorno.ok === 1){
      this.event = retorno.event;

      this.electronService.ipcRenderer.send("set-title", "Administrar Evento: ".concat(retorno.event.name));
    }
  }

  getTimeControl(){
    if(this.event){
      switch(this.event.time_control){
        case "STD":
          return "Convencional";
        case "RPD":
          return "Rápido";
        case "BTZ":
          return "Blitz/Relâmpago"
      }
    }
  }

  edit(content){
    this.edit_event = JSON.parse(JSON.stringify(this.event));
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

  toggleEventDetails(){
    this.show_event_details = !this.show_event_details;
    localStorage.setItem(EVENT_DETAILS_KEY, this.show_event_details ? '1' : '0');
  }

  // Botão "Hoje" ao lado das datas.
  setToday(field: 'date_start' | 'date_finish'){
    this.edit_event[field] = todayBr();
  }

  async save(){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.events.update", this.edit_event);
    if(retorno && retorno.ok === 1){
      this.getEvent();
      this.modalService.dismissAll();
    }else{
      // Ex.: data incompleta ou final antes da inicial (antes não aparecia nada).
      Swal.fire({
        title: 'Erro!',
        text: (retorno && retorno.message) ? retorno.message : 'Não foi possível salvar o evento.',
        icon: 'error',
        confirmButtonText: 'Fechar'
      });
    }
  }

}
