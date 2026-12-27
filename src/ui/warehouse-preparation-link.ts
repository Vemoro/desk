import type { ReservationLink } from './project-views';

export type WarehousePreparationAction='issue'|'return'|'consume';
export type WarehousePreparationLink=ReservationLink & {action:WarehousePreparationAction};

export const warehousePreparationLabels:Record<WarehousePreparationAction,string>={
  issue:'Ausgabe vorbereiten',
  return:'Rückgabe vorbereiten',
  consume:'Verbrauch vorbereiten',
};

export function warehousePreparationHash(action:WarehousePreparationAction,projectId:string,reservationId:string) {
  return `#warehouse/${action}/${projectId}/${reservationId}`;
}
