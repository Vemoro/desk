import { type Page } from '@playwright/test';

const confirmations={
  Abgesagt:{title:'Projekt absagen?',action:'Absage bestätigen'},
  Abgerechnet:{title:'Projekt abrechnen?',action:'Abrechnung bestätigen'},
};

export function projectStageDialog(page:Page,stage:keyof typeof confirmations) {
  const {title,action}=confirmations[stage];
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  return {dialog,confirm:dialog.getByRole('button',{name:action,exact:true}),
    cancel:dialog.getByRole('button',{name:'Abbrechen',exact:true})};
}
