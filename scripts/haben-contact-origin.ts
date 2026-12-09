import { db } from '../src/server/db';
import { applyHabenContactOrigins, previewHabenContactOrigins } from '../src/server/haben-contact-origin';

try {
  const [, , action, origin, ...arguments_] = process.argv;
  if (action==='preview' && origin && arguments_.length) {
    console.log(JSON.stringify(await previewHabenContactOrigins(origin,arguments_),null,2));
  } else if (action==='apply' && origin && arguments_.length===1) {
    console.log(JSON.stringify(await applyHabenContactOrigins(origin,await Bun.file(arguments_[0]!).json())));
  } else {
    throw new Error('Aufruf: bun run haben:kontakt-herkunft preview <Haben-Adresse> <Desk-Kontakt-ID> [...] oder apply <Haben-Adresse> <Vorschaudatei>.');
  }
} finally {
  await db.close();
}
