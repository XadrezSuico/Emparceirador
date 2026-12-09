import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { HomeComponent } from './home.component';
import { TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { RouterTestingModule } from '@angular/router/testing';
import { ELECTRON_SERVICE_MOCK_PROVIDER } from '../testing/electron-service.mock';

describe('HomeComponent', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      providers: [ELECTRON_SERVICE_MOCK_PROVIDER, provideTranslateService()],
      declarations: [HomeComponent],
      schemas: [NO_ERRORS_SCHEMA],
      imports: [TranslatePipe, RouterTestingModule]
    }).compileComponents();

    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should render title in a h1 tag', waitForAsync(() => {
    const compiled = fixture.debugElement.nativeElement;
    expect(compiled.querySelector('h1').textContent).toContain(
      'XadrezSuíço Emparceirador'
    );
  }));
});
