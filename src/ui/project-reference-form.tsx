import { api, type Row } from './client';
import { Form, type Run } from './widgets';

function referenceInputValue(reference:string) {
  // Einzeilige HTML-Eingaben entfernen Zeilenumbrüche aus gespeicherten Werten.
  return reference.replace(/[\r\n]/g,'').trim();
}

export function ProjectReferenceForm({project,run}:{project:Row;run:Run}) {
  const offerReference=project.offer_ref ?? '';
  const invoiceReference=project.invoice_ref ?? '';
  const completed=project.stage==='complete';
  const requireInvoice=completed && Boolean(invoiceReference.trim());
  return <Form key={JSON.stringify([project.id,offerReference,invoiceReference])} caption="Referenzen speichern" revealError
    className="form-grid project-reference-form" fields={[
    {name:'offer_ref',label:'Angebotsreferenz',value:offerReference},
    {name:'invoice_ref',label:'Rechnungsreferenz',value:invoiceReference,required:requireInvoice,
      hint:completed?'Für abgerechnete Projekte ist eine Rechnungsreferenz erforderlich.':undefined,
      validate:value=>requireInvoice && !value.trim()?'Gib eine Rechnungsreferenz ein.':undefined},
  ]} submit={async(fields)=>{
    const offer_ref=fields.offer_ref.trim();
    const invoice_ref=fields.invoice_ref.trim();
    const changes:Record<string,string>={};
    if(offer_ref!==referenceInputValue(offerReference)) changes.offer_ref=offer_ref;
    if(invoice_ref!==referenceInputValue(invoiceReference)) changes.invoice_ref=invoice_ref;
    if(Object.keys(changes).length) {
      await run(()=>api(`projects/${project.id}`,'PATCH',changes),'Referenzen gespeichert.',{reportWriteRejection:true});
    }
  }}/>;
}
