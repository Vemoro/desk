import { downloadBlob, type Row } from './client';
import { csvFile, csvText } from './csv';
import type { Data } from './projects';

const columns='Artikelnummer;Artikel;Inventarnummer;Lagerort;Physisch;Reserviert;Frei;Mindestbestand;Fehlmenge zum Mindestbestand';

export function downloadWarehouseStock(rows:Row[],{items,locations}:Pick<Data,'items'|'locations'>) {
  const articles=new Map(items.map(item=>[item.id,item]));
  const places=new Map(locations.map(location=>[location.id,location.name]));
  const lines=rows.map(row=>{
    const article=articles.get(row.item_id);
    const minimum=row.minimum ?? '';
    const shortage=minimum==='' ? '' : Math.max(0,minimum-row.physical);
    return [
      csvText(article?.code ?? ''),
      csvText(article?.name ?? ''),
      csvText(article?.inventory_number ?? ''),
      csvText(places.get(row.location_id) ?? ''),
      row.physical,row.reserved,row.free,minimum,shortage,
    ].join(';');
  });
  downloadBlob('lagerbestand.csv',csvFile([columns,...lines]));
}
