import { z } from 'zod';
import { id } from './contracts';
import { listCore,listCoreById,listProjectLines,type CursorCollection } from './core';
import { DeskError } from './errors';

type ListQuery = { limit:number; offset:number; searchParams:URLSearchParams };

export const listCursor=z.union([z.literal('start'),id]).describe(
  'Optionale Reihenfolge nach Eintrags-ID. Mit start beginnen, dann die letzte ID als cursor senden. offset muss 0 bleiben.',
).optional();
export const lineProjectFilter=id.optional().describe(
  'Kalkulationspositionen auf ein vorhandenes Projekt begrenzen. Unbekannte Projekt-IDs ergeben HTTP 404.',
);

export function readListCursor({offset,searchParams}:ListQuery,schema:z.ZodType<string|undefined>=listCursor) {
  const cursor=schema.parse(searchParams.get('cursor') ?? undefined);
  if(cursor!==undefined && offset!==0) throw new DeskError(400,'Mit einem Cursor muss der Offset 0 sein.');
  return cursor;
}

export function listWithCursor(name:CursorCollection,context:ListQuery) {
  const {limit,offset,searchParams}=context;
  const cursor=readListCursor(context);
  const projectId=name==='lines' ? lineProjectFilter.parse(searchParams.get('project_id') ?? undefined) : undefined;
  if(projectId!==undefined) return listProjectLines(projectId,limit,offset,cursor);
  return cursor===undefined ? listCore(name,limit,offset) : listCoreById(name,limit,cursor);
}
