import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ElectronService } from '../../../../../../core/services';
import { Category } from '../../../../../../_interfaces/category';

import Swal from 'sweetalert2';

@Component({
    selector: 'app-categories-tournament',
    templateUrl: './categories-tournament.component.html',
    styleUrls: ['./categories-tournament.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class CategoriesTournamentComponent implements OnInit {

  @Input()
  tournament_uuid;

  categories:Array<Category> = [];

  category:Category = {
    uuid:'',
    name:''
  };

  constructor(
    private electronService: ElectronService,
    private modalService: NgbModal
  ) { }

  ngOnInit() {
    if(this.tournament_uuid){
      this.list();
    }
  }
  async list(){
    let  retorno = await this.electronService.ipcRenderer.invoke("controller.categories.listFromTournament", this.tournament_uuid);
    if(retorno.ok){
      this.categories = retorno.categories;
    }
  }


  async get(content,uuid){
    let  retorno = await this.electronService.ipcRenderer.invoke("controller.categories.get", uuid);
    if(retorno.ok){
      this.category = retorno.category;

      this.open(content);
    }
  }

  new_category(content){
    this.category = {
      uuid:'',
      name:''
    };

    this.open(content);
  }


	open(content) {
		this.modalService.open(content, { ariaLabelledBy: 'modal-basic-title' }).result.then(
			(result) => {
			},
			(reason) => {
			},
		);
	}

  async save(){
    let retorno;
    if(this.category.uuid){
      retorno = await this.electronService.ipcRenderer.invoke("controller.categories.update", this.category);
    }else{
      retorno = await this.electronService.ipcRenderer.invoke("controller.categories.create", this.tournament_uuid, this.category);
    }
    if(retorno && retorno.ok === 1){
      this.list();
      this.modalService.dismissAll();
    }else{
      this.showError(retorno, 'Não foi possível salvar a categoria.');
    }
  }


  async remove(uuid){
    let retorno = await this.electronService.ipcRenderer.invoke("controller.categories.remove", uuid);
    if(retorno && retorno.ok === 1){
      this.list();
    }else{
      // Ex.: categoria com jogadores não pode ser apagada.
      this.showError(retorno, 'Não foi possível apagar a categoria.');
    }
  }

  showError(retorno, default_message: string){
    Swal.fire({
      title: 'Erro!',
      text: (retorno && retorno.message) ? retorno.message : default_message,
      icon: 'error',
      confirmButtonText: 'Fechar'
    });
  }

}
