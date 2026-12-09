import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';

import { DashboardEventComponent } from './dashboard-event.component';
import { ELECTRON_SERVICE_MOCK_PROVIDER } from '../../../testing/electron-service.mock';

// Teste de fumaça: o componente é criado com os módulos que o template usa.
// Componentes filhos e atributos de outras bibliotecas (fa-icon, mask...) são
// ignorados pelo NO_ERRORS_SCHEMA.
describe('DashboardEventComponent', () => {
  let component: DashboardEventComponent;
  let fixture: ComponentFixture<DashboardEventComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [ELECTRON_SERVICE_MOCK_PROVIDER],
      declarations: [DashboardEventComponent],
      imports: [FormsModule, NgbModule, RouterTestingModule],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(DashboardEventComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
