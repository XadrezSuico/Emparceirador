import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { faArrowRightFromBracket, faFolderOpen } from '@fortawesome/free-solid-svg-icons';

@Component({
    selector: 'app-event-dashboard-nav',
    templateUrl: './event-dashboard-nav.component.html',
    styleUrls: ['./event-dashboard-nav.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class EventDashboardNavComponent implements OnInit {

  // "Sair" volta para a lista de eventos (antes usava o ícone de "+").
  faExit = faArrowRightFromBracket;
  faOpen = faFolderOpen;
  constructor() { }

  ngOnInit() {
  }

}
