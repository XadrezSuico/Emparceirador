/* tslint:disable:no-unused-variable */
import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { DebugElement } from '@angular/core';

import { CategoriesTournamentComponent } from './categories-tournament.component';
import { ELECTRON_SERVICE_MOCK_PROVIDER } from '../../../../../../testing/electron-service.mock';

describe('CategoriesTournamentComponent', () => {
  let component: CategoriesTournamentComponent;
  let fixture: ComponentFixture<CategoriesTournamentComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [ELECTRON_SERVICE_MOCK_PROVIDER],
      declarations: [ CategoriesTournamentComponent ]
    })
    .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(CategoriesTournamentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
