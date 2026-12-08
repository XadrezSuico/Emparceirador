import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { TournamentType } from '../../../../../../_interfaces/_enums/_tournament_type';

import { ResultsTournamentComponent } from './results-tournament.component';
import { ELECTRON_SERVICE_MOCK_PROVIDER } from '../../../../../../testing/electron-service.mock';

// Teste de fumaça: o componente é criado com os módulos que o template usa.
// Componentes filhos e atributos de outras bibliotecas (fa-icon, mask...) são
// ignorados pelo NO_ERRORS_SCHEMA.
describe('ResultsTournamentComponent', () => {
  let component: ResultsTournamentComponent;
  let fixture: ComponentFixture<ResultsTournamentComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [ELECTRON_SERVICE_MOCK_PROVIDER],
      declarations: [ResultsTournamentComponent],
      imports: [FormsModule, NgbModule, RouterTestingModule],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(ResultsTournamentComponent);
    component = fixture.componentInstance;
    component.tournament = {
      uuid: 'tournament-uuid',
      name: 'Torneio de teste',
      tournament_type: TournamentType.SWISS,
      rounds_number: 5,
      forfeit_win_points: 1,
      bye_points: 1,
      categories: [],
      tiebreaks: [],
    };
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
