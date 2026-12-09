import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ElectronService } from './core/services';
import { TranslateService } from '@ngx-translate/core';
import { APP_CONFIG } from '../environments/environment';
import { ActivatedRoute, Router } from '@angular/router';
import Swal from 'sweetalert2';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AppComponent {
  constructor(
    private electronService: ElectronService,
    private translate: TranslateService,
    private route: ActivatedRoute,
    private router: Router
  ) {
    this.translate.setFallbackLang('en');

    // Avisos da gravação do arquivo do evento (pen drive removido, pasta sem permissão...).
    if (this.electronService.isElectron) {
      this.electronService.ipcRenderer.on("controllers.events.export.error", (_event, value) => {
        Swal.fire({
          title: 'Arquivo do evento não foi gravado',
          text: (value && value.message) ? value.message : 'Não foi possível gravar o arquivo do evento.',
          icon: 'warning',
          confirmButtonText: 'Entendi'
        });
      });
      this.electronService.ipcRenderer.on("controllers.events.export.ok", (_event, value) => {
        Swal.fire({
          title: 'Arquivo do evento',
          text: (value && value.message) ? value.message : 'O arquivo do evento voltou a ser gravado.',
          icon: 'success',
          confirmButtonText: 'Fechar',
          toast: true,
          position: 'top-right',
          timer: 5000,
          timerProgressBar: true,
        });
      });
    }

    this.route.queryParams
      .subscribe(params => {
        if(params.elec_route) this.router.navigate([params.elec_route]);
      }
    );
  }
}
