import { z } from 'zod';
import type { StockRouteRegistration } from './api';
import { listCursor } from './api-list';
import { movementInput, movementCorrection, stockTransferInput, stockTransferResponse } from './contracts';
import { correctMovement, createMovement, listStock } from './stock';
import { listMovements } from './stock-ledger';
import { transferStock } from './stock-transfers';
import { changeStockMinimum, readStockMinimum } from './stock-minimums';
import { stockMinimumInput, stockMinimumState, stockMinimumConflictResponse, stockResponse } from './stock-minimum-contracts';
import { confirmStockCount, listStockCountHistory, readStockCount, readStockCountEntry } from './stock-counts';
import {
  stockCountConflictResponse, stockCountEntry, stockCountHistory, stockCountInput, stockCountResult, stockCountState,
} from './stock-count-contracts';

const stockCountCursor=listCursor.describe(
  'Mit start beginnen, dann die letzte Zählungs-ID desselben Artikels und Lagerorts senden. Reihenfolge nach Zeitpunkt absteigend und ID. offset muss 0 bleiben.',
);

export function registerStockRoutes({get,action,readListCursor,movementCursor}:StockRouteRegistration) {
  get('/stock','Lagerbestand je Lagerort',()=>listStock(),{response:stockResponse});
  const stockMinimumPath='/stock/minimums/{item_id}/{location_id}';
  get(stockMinimumPath,'Mindestbestand für Artikel und Lagerort lesen',
    ({path,query})=>readStockMinimum(query,path[2],path[3]),{response:stockMinimumState,notFound:'Artikel oder Lagerort fehlt'});
  action('PATCH',stockMinimumPath,'Mindestbestand setzen oder entfernen',stockMinimumInput,
    ({path,query},input)=>changeStockMinimum(query,path[2],path[3],input),
    {expectAccount:true,accountAccess:'shared',response:stockMinimumState,conflictResponse:stockMinimumConflictResponse,notFound:'Artikel oder Lagerort fehlt'});
  action('POST','/stock/transfers','Bestand zwischen Lagerorten umlagern',stockTransferInput,
    ({actor,requestKey,query},input)=>transferStock(query,input,actor.id,requestKey),
    {keyed:true,expectAccount:true,accountAccess:'shared',response:stockTransferResponse,notFound:'Artikel oder Lagerort fehlt'});
  get('/movements','Lagerbewegungen',context=>listMovements(context.limit,context.offset,readListCursor(context)),{
    pageOrder:'Zeitpunkt absteigend, ID',
    queryParameters:{cursor:movementCursor},
  });
  action('POST','/movements','Lagerbewegung erfassen',movementInput,({actor,requestKey},input)=>createMovement(input,actor.id,requestKey),{keyed:true,expectAccount:true});
  action('POST','/movements/{id}/corrections','Wareneingang oder Verbrauch korrigieren',movementCorrection,({path,actor,requestKey},input)=>
    correctMovement(path[1],input,actor.id,requestKey),{keyed:true});

  const countPair='/stock/counts/{item_id}/{location_id}';
  const notFound='Artikel oder Lagerort fehlt';
  get(countPair,'Buchbestand zur Zählung lesen',
    ({path,query})=>readStockCount(query,path[2],path[3]),{response:stockCountState,notFound});
  action('POST',countPair,'Bestandszählung bestätigen',stockCountInput,
    ({path,query,actor,requestKey},input)=>confirmStockCount(query,path[2],path[3],input,actor.id,requestKey),
    {keyed:true,expectAccount:true,accountAccess:'shared',response:stockCountResult,
      conflictResponse:z.union([stockCountConflictResponse,z.strictObject({error:z.string(),code:z.literal('stock_count_capacity').optional()})]),notFound});
  get(countPair+'/history','Zählverlauf lesen',
    context=>listStockCountHistory(context.query,context.path[2],context.path[3],context.limit,context.offset,
      readListCursor(context,stockCountCursor)),
    {response:stockCountHistory,pageOrder:'Zeitpunkt absteigend, ID',queryParameters:{cursor:stockCountCursor},notFound});
  get('/stock/counts/{id}','Bestätigte Zählung lesen',
    ({query,path})=>readStockCountEntry(query,path[2]),{response:stockCountEntry,notFound:'Zählung fehlt'});
}
