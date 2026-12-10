import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { TranslatePipe } from '@ngx-translate/core';

import { PageNotFoundComponent } from './components/';
import { WebviewDirective } from './directives/';
import { FormsModule } from '@angular/forms';
import { PlayerNamePipe } from './pipes/player-name.pipe';

@NgModule({
  declarations: [PageNotFoundComponent, WebviewDirective],
  imports: [CommonModule, TranslatePipe, FormsModule, PlayerNamePipe],
  exports: [TranslatePipe, WebviewDirective, FormsModule, PlayerNamePipe]
})
export class SharedModule {}
