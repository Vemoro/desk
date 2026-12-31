import type { Row } from './client';
import { ProjectEditForm } from './project-edit-form';
import type { ProjectFieldWriter } from './project-field-write';

export function ProjectReferenceForm({project,write}:{project:Row;write:ProjectFieldWriter}) {
  const offerReference=project.offer_ref ?? '';
  const invoiceReference=project.invoice_ref ?? '';
  const completed=project.stage==='complete';
  const requireInvoice=completed && Boolean(invoiceReference.trim());
  return <ProjectEditForm group="billing" caption="Referenzen speichern" write={write}
    className="form-grid project-reference-form" fields={[
    {name:'offer_ref',label:'Angebotsreferenz',value:offerReference},
    {name:'invoice_ref',label:'Rechnungsreferenz',value:invoiceReference,required:requireInvoice,
      hint:completed?'Für abgerechnete Projekte ist eine Rechnungsreferenz erforderlich.':undefined,
      validate:value=>requireInvoice && !value.trim()?'Gib eine Rechnungsreferenz ein.':undefined},
  ]}/>;
}
