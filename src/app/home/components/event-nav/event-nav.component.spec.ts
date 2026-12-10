/* tslint:disable:no-unused-variable */
import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { DebugElement, NO_ERRORS_SCHEMA } from '@angular/core';

import { EventNavComponent } from './event-nav.component';
import { ELECTRON_SERVICE_MOCK_PROVIDER } from '../../../testing/electron-service.mock';

describe('EventNavComponent', () => {
  let component: EventNavComponent;
  let fixture: ComponentFixture<EventNavComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [ELECTRON_SERVICE_MOCK_PROVIDER],
      declarations: [ EventNavComponent ],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(EventNavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
