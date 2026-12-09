import { db } from '../src/server/db';
import { confirmZammadTickets, previewZammadConfirmation } from '../src/server/zammad-legacy-confirmation';

try {
  const [, , command, ...args]=process.argv;
  if (command==='preview' && args.length>=2) {
    const [address,...projects]=args;
    console.log(JSON.stringify(await previewZammadConfirmation(address,projects),null,2));
  } else if (command==='apply' && !args.length) {
    console.log(JSON.stringify(await confirmZammadTickets(JSON.parse(await Bun.stdin.text()))));
  } else {
    throw new Error('Aufruf: bun run zammad:confirm preview <frühere Zammad-Adresse> <Projekt-ID> … | bun run zammad:confirm apply < vorschau.json');
  }
} finally {
  await db.close();
}
