import { strict as assert } from 'node:assert';
import { writeFile } from 'node:fs/promises';
import { db } from './src/server/db/index.ts';
import { handleApiRequest } from './src/server/modules/api/index.ts';
import { cancelDocument, reenterDocument } from './src/server/modules/belege/cancellation.ts';
import { uploadDocument, updateDocument, bookDocument } from './src/server/modules/belege/documents.ts';
import { createCostCenter } from './src/server/modules/kostenstellen/index.ts';
import { createMcpToken, setMcpEnabled } from './src/server/modules/mcp/index.ts';

const database = new URL(process.env.DATABASE_URL ?? '');
assert.equal(database.hostname, '127.0.0.1');
assert.equal(database.pathname, '/haben_test');
const credentialFile = process.env.HABEN_PROBE_FILE;
assert.ok(credentialFile);
const sql = db.$client;
const actor = 'synthetic-desk-interop';
await sql`insert into "user" (id, name, email, role)
  values (${actor}, 'Muster Auftragsservice', 'interop@example.test', 'inhaber')`;
await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland)
  values (1, 'Muster Auftragsservice', 'ist', 'SKR03', 'NI')`;
await setMcpEnabled(actor, true);
const originalCenter = await createCostCenter(actor, { dimension: 'kost1', code: 'A', name: 'Büroinstallation' });
const replacementCenter = await createCostCenter(actor, { dimension: 'kost1', code: 'B', name: 'Nacharbeit' });
const secondDimension = await createCostCenter(actor, { dimension: 'kost2', code: 'NORD', name: 'Region Nord' });
const { id: originalId } = await uploadDocument(actor, {
  filename: 'musterbeleg.jpg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 3]),
});
const baseDocument = {
  supplierName: 'Muster Materialhandel', supplierUstId: '', invoiceNumber: 'MUSTER-001',
  documentDate: '2026-01-08', dueDate: null, note: '', payment: 'bank' as const,
  amounts: [{ taxRate: 1900, net: 10000, tax: 1900 }],
};
await updateDocument(actor, originalId, {
  ...baseDocument,
  positions: [
    { category: 'buero', taxRate: 1900, net: 6000, kost1Id: originalCenter, kost2Id: secondDimension },
    { category: 'buero', taxRate: 1900, net: 4000 },
  ],
});
await bookDocument(actor, originalId);

// Lock only the synthetic January tax period so the reversal is posted in February.
await sql`insert into vat_returns (year, month, status, source, sent_at, locked_at)
  values (2026, 1, 'sent', 'manuell', now(), now())`;
await cancelDocument(actor, originalId, {}, '2026-02-03');
const replacementId = await reenterDocument(actor, originalId);
await updateDocument(actor, replacementId, {
  ...baseDocument, documentDate: '2026-02-05',
  positions: [{ category: 'buero', taxRate: 1900, net: 10000, kost1Id: replacementCenter }],
});
await bookDocument(actor, replacementId);

const costs = await createMcpToken({ name: 'Desk-Ist-Kosten', days: 30, scopes: ['ist-kosten:lesen'] }, new Date(), actor);
const other = await createMcpToken({ name: 'Anderes Leserecht', days: 30, scopes: ['belege:lesen'] }, new Date(), actor);
await writeFile(credentialFile, JSON.stringify({
  token: costs.token, otherToken: other.token, originalId, replacementId,
}), { mode: 0o600, flag: 'wx' });
Bun.serve({
  hostname: '127.0.0.1', port: 4330,
  fetch(request) {
    return new URL(request.url).pathname === '/ready' ? new Response(null, { status: 204 }) : handleApiRequest(request);
  },
});
