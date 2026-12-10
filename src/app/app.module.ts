import { BrowserModule } from '@angular/platform-browser';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { CoreModule } from './core/core.module';
import { SharedModule } from './shared/shared.module';

import { AppRoutingModule } from './app-routing.module';

// NG Translate
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';

import { HomeModule } from './home/home.module';
import { DetailModule } from './detail/detail.module';

import { AppComponent } from './app.component';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { provideNgxMask } from 'ngx-mask';
import { PrintLayoutComponent } from './print/print-layout/print-layout.component';
import { ListPlayersComponent } from './print/reports/list-players/list-players.component'


@NgModule({ declarations: [AppComponent,],
    bootstrap: [AppComponent], imports: [BrowserModule,
        FormsModule,
        CoreModule,
        SharedModule,
        HomeModule,
        DetailModule,
        AppRoutingModule,
        NgbModule,
        FontAwesomeModule], providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideNgxMask(),
        provideTranslateService({ loader: provideTranslateHttpLoader({ prefix: './assets/i18n/', suffix: '.json' }) })] })
export class AppModule {}
