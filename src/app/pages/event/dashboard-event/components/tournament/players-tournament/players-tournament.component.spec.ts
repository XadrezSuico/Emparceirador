/* tslint:disable:no-unused-variable */
import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { DebugElement } from '@angular/core';

import { PlayersTournamentComponent } from './players-tournament.component';
import { ELECTRON_SERVICE_MOCK_PROVIDER } from '../../../../../../testing/electron-service.mock';

describe('PlayersTournamentComponent', () => {
  let component: PlayersTournamentComponent;
  let fixture: ComponentFixture<PlayersTournamentComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [ELECTRON_SERVICE_MOCK_PROVIDER],
      declarations: [ PlayersTournamentComponent ]
    })
    .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(PlayersTournamentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
