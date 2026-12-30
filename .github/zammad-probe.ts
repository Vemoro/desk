import { strict as assert } from 'node:assert';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const deskOrigin = 'http://127.0.0.1:4331';
const zammadOrigin = 'http://127.0.0.1:4330';
const mailboxOrigin = 'http://127.0.0.1:4332';
const recipient = 'mara@example.test';
const name = 'Musterangebot.pdf';
const subject = 'Desk-Probe mit PDF ' + randomUUID();
const body = 'Anbei das synthetische Musterangebot.';
const password = () => randomBytes(24).toString('hex');

function pdfFixture() {
  const page = 'BT /F1 14 Tf 36 96 Td (Muster Auftragsservice) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    ['<< /Length ' + page.length + ' >>', 'stream', page, 'endstream'].join('\n'),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  for (const [index, object] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ');
    pdf += [String(index + 1) + ' 0 obj', object, 'endobj', ''].join('\n');
  }
  return Buffer.from(pdf + ['xref', '0 6', ...offsets, 'trailer', '<< /Size 6 /Root 1 0 R >>', 'startxref', String(pdf.length), '%%EOF', ''].join('\n'));
}

const token = process.env.ZAMMAD_TOKEN;
assert.ok(token);
const deskPassword = password();

// Simulate a gateway failure after the real Zammad instance has stored an article.
let loseNextArticleResponse = false;
let changeNextArticleReference = false;
let articleWrites = 0;
let forwardedSuccesses = 0;
const proxy = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const incoming = new URL(request.url);
    const target = new URL(incoming.pathname + incoming.search, zammadOrigin);
    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.set('accept-encoding', 'identity');
    const payload = request.body ? await request.arrayBuffer() : undefined;
    const sendsArticle = request.method === 'POST' && incoming.pathname === '/api/v1/ticket_articles';
    if (sendsArticle) articleWrites++;
    const upstream = await fetch(target, { method: request.method, headers, body: payload, redirect: 'manual' }).catch(error => {
      console.error('Zammad test proxy could not forward request:', request.method, incoming.pathname);
      throw error;
    });
    console.log('Zammad test proxy:', request.method, incoming.pathname, upstream.status);
    if (sendsArticle && loseNextArticleResponse && upstream.status === 201) {
      forwardedSuccesses++;
      loseNextArticleResponse = false;
      await upstream.body?.cancel();
      return new Response(null, { status: 502 });
    }
    if (sendsArticle && changeNextArticleReference && upstream.status === 201) {
      changeNextArticleReference = false;
      const article = await upstream.json();
      return Response.json({ ...article, body: article.body.replace(/Desk-Referenz: [^\r\n]+$/, 'Desk-Referenz: ' + randomUUID()) },
        { status: 201 });
    }
    const contentType = upstream.headers.get('content-type');
    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status, headers: contentType ? { 'content-type': contentType } : undefined,
    });
  },
});
const deskEnv = {
  ...process.env, HOST: '127.0.0.1', PORT: '4331', NITRO_HOST: '127.0.0.1', NITRO_PORT: '4331',
  DESK_ORIGIN: deskOrigin, DESK_AUTH_SECRET: password(), DESK_ADMIN_PASSWORD: deskPassword,
  HABEN_URL: '', HABEN_TOKEN: '', ZAMMAD_URL: proxy.url.origin, ZAMMAD_TOKEN: token,
};
const admin = Bun.spawnSync(['bun', 'scripts/admin.ts', 'desk-probe@example.test', 'Muster Auftragsservice'], { env: deskEnv });
assert.equal(admin.exitCode, 0, 'Desk-Testkonto anlegen');
const desk = Bun.spawn(['bun', 'run', 'start'], { env: deskEnv, stdout: 'ignore', stderr: 'ignore' });
let phase = 'Desk-Start und Anmeldung';
try {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await fetch(deskOrigin + '/api/v1/ready').then(response => response.ok).catch(() => false)) break;
    await Bun.sleep(250);
  }
  const login = await fetch(deskOrigin + '/api/v1/login', {
    method: 'POST', headers: { Origin: deskOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'desk-probe@example.test', password: deskPassword }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  assert.ok(cookie);

  async function api(service: 'desk' | 'zammad', path: string, value?: object, expected = 200) {
    const origin = service === 'desk' ? deskOrigin : zammadOrigin;
    const headers: Record<string, string> = { Origin: origin, 'Content-Type': 'application/json' };
    if (service === 'desk') headers.Cookie = cookie;
    else headers.Authorization = 'Token token=' + token;
    const response = await fetch(origin + '/api/v1' + path, {
      method: value === undefined ? 'GET' : 'POST',
      headers, redirect: 'error', signal: AbortSignal.timeout(20_000),
      body: value === undefined ? undefined : JSON.stringify(value),
    });
    assert.equal(response.status, expected, service + ' ' + path + ' HTTP');
    return response.json();
  }

  phase = 'Synthetisches Ticket in Zammad anlegen';
  const ticket = await api('zammad', '/tickets', {
    title: 'Büroinstallation – Musteranfrage', group_id: Number(process.env.ZAMMAD_GROUP),
    customer_id: Number(process.env.ZAMMAD_CUSTOMER),
    article: { subject: 'Musteranfrage', body: 'Synthetische Ausgangsnotiz', type: 'note', internal: true },
  }, 201);
  assert.ok(Number.isInteger(ticket.id));
  phase = 'Ticket über die Desk-API mit dem Musterprojekt verknüpfen';
  const contact = await api('desk', '/contacts', { name: 'Mara Muster', email: recipient }, 201);
  const project = await api('desk', '/projects', { name: 'Büroinstallation', contact_id: contact.id }, 201);
  const path = '/projects/' + project.id + '/zammad';
  const link = await api('desk', path + '/link', { id: ticket.id }, 201);
  const initial = await api('desk', path);
  assert.equal(initial.ticket.id, ticket.id);
  assert.ok(initial.articles.some((item: { kind: string; body: string }) =>
    item.kind === 'internal-note' && item.body.includes('Synthetische Ausgangsnotiz')));

  phase = 'Desk sendet PDF über Zammad';
  const pdf = pdfFixture();
  const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
  const message = { id: randomUUID(), revision: link.revision, recipient, subject, body,
    attachment: { name, data: pdf.toString('base64') } };
  const sent = await api('desk', path + '/messages', message, 201);
  assert.equal(sent.status, 'sent');

  phase = 'Desk zeigt Artikel und unveränderten Download';
  const current = await api('desk', path);
  const articles = current.articles.filter((item: { kind: string; body: string }) =>
    item.kind === 'outgoing-email' && item.body.includes(body));
  assert.equal(articles.length, 1);
  const article = articles[0];
  const attachment = article.attachments.find((entry: { filename: string }) => entry.filename === name);
  assert.ok(attachment?.id);
  assert.equal(current.outgoing.find((attempt: { id: string }) => attempt.id === message.id)?.status, 'sent');
  const query = new URLSearchParams({ ticket: String(ticket.id), article: String(article.id),
    attachment: String(attachment.id), revision: link.revision });
  const download = await fetch(deskOrigin + '/api/v1' + path + '/attachment?' + query, {
    headers: { Cookie: cookie }, signal: AbortSignal.timeout(20_000),
  });
  assert.equal(download.status, 200);
  assert.equal(sha256(new Uint8Array(await download.arrayBuffer())), sha256(pdf));
  const retry = await api('desk', path + '/messages', message, 201);
  assert.equal(retry.status, 'sent');

  phase = 'Empfangenes SMTP-MIME und PDF prüfen';
  async function messages(expectedSubject = subject) {
    const response = await fetch(mailboxOrigin + '/api/v1/messages', { signal: AbortSignal.timeout(5_000) });
    assert.equal(response.status, 200);
    const list = await response.json();
    return list.messages.filter((entry: { Subject: string }) => entry.Subject.includes(expectedSubject));
  }
  let matches: { ID: string }[] = [];
  for (let attempt = 0; attempt < 80; attempt++) {
    matches = await messages();
    if (matches.length > 0) break;
    await Bun.sleep(500);
  }
  assert.equal(matches.length, 1);
  const raw = await fetch(mailboxOrigin + '/api/v1/message/' + encodeURIComponent(matches[0].ID) + '/raw',
    { signal: AbortSignal.timeout(10_000) });
  assert.equal(raw.status, 200);
  const mimeCheck = Bun.spawnSync(['python3', '-c', [
    'import hashlib, sys',
    'from email import policy',
    'from email.message import EmailMessage',
    'from email.parser import BytesParser',
    'mail = BytesParser(policy=policy.default).parse(sys.stdin.buffer)',
    'assert [address.addr_spec for address in mail["To"].addresses] == [sys.argv[1]]',
    'assert sys.argv[2] in str(mail["Subject"])',
    'text = mail.get_body(preferencelist=("plain", "html"))',
    'assert text and sys.argv[3] in text.get_content()',
    'files = list(mail.iter_attachments())',
    'assert len(files) == 1 and files[0].get_filename() == sys.argv[4]',
    'assert files[0].get_content_type() == "application/pdf"',
    'assert hashlib.sha256(files[0].get_payload(decode=True)).hexdigest() == sys.argv[5]',
  ].join('\n'), recipient, subject, body, name, sha256(pdf)], {
    stdin: new Uint8Array(await raw.arrayBuffer()), stdout: 'ignore', stderr: 'ignore',
  });
  assert.equal(mimeCheck.exitCode, 0);
  assert.equal((await messages()).length, 1);
  const after = await api('desk', path);
  assert.equal(after.articles.filter((item: { kind: string; body: string }) =>
    item.kind === 'outgoing-email' && item.body.includes(body)).length, 1);
  phase = 'Unklaren Sendeausgang anhand des Ticketverlaufs auflösen';
  const uncertain = { ...message, id: randomUUID(), subject: 'Unklarer Sendeausgang ' + randomUUID(),
    body: 'Synthetische Nachricht bei unklarem Sendeausgang.' };
  const writesBefore = articleWrites;
  loseNextArticleResponse = true;
  const firstAttempt = await api('desk', path + '/messages', uncertain, 201);
  assert.equal(firstAttempt.status, 'unknown');
  assert.equal(forwardedSuccesses, 1);
  assert.equal(articleWrites, writesBefore + 1);
  const review = await api('desk', path + '/outgoing/' + uncertain.id,
    { retry: true, revision: link.revision }, 201);
  assert.equal(review.status, 'sent');
  assert.equal(articleWrites, writesBefore + 1);
  assert.equal((await api('desk', path + '/messages', uncertain, 201)).status, 'sent');
  assert.equal(articleWrites, writesBefore + 1);
  const reconciled = await api('desk', path);
  assert.equal(reconciled.outgoing.find((attempt: { id: string }) => attempt.id === uncertain.id)?.status, 'sent');
  assert.equal(reconciled.articles.filter((item: { kind: string; body: string }) =>
    item.kind === 'outgoing-email' && item.body.includes(uncertain.body)).length, 1);

  phase = 'SMTP-Eingang nach unklarem Sendeausgang prüfen';
  let recoveredMails = await messages(uncertain.subject);
  for (let attempt = 0; recoveredMails.length === 0 && attempt < 80; attempt++) {
    await Bun.sleep(500);
    recoveredMails = await messages(uncertain.subject);
  }
  assert.equal(recoveredMails.length, 1);

  phase = 'Direkte Bestätigung einer internen Zammad-Notiz';
  const note = { id: randomUUID(), ticketId: ticket.id, revision: link.revision,
    body: 'Synthetische interne Desk-Notiz.' };
  const writesBeforeNote = articleWrites;
  const noted = await api('desk', path + '/notes', note, 201);
  assert.equal(noted.status, 'sent');
  const withNote = await api('desk', path);
  assert.equal(withNote.articles.filter((item: { kind: string; body: string }) =>
    item.kind === 'internal-note' && item.body.includes(note.body)).length, 1);
  assert.equal(articleWrites, writesBeforeNote + 1);

  phase = 'Abweichende Referenz in HTTP 201 abweisen und über den Originalartikel klären';
  const wrongReceipt = { ...note, id: randomUUID(), body: 'Andere interne Desk-Notiz.' };
  changeNextArticleReference = true;
  const unconfirmed = await api('desk', path + '/notes', wrongReceipt, 201);
  assert.equal(changeNextArticleReference, false);
  assert.equal(unconfirmed.status, 'unknown');
  const noteReview = await api('desk', path + '/outgoing/' + wrongReceipt.id,
    { retry: true, revision: link.revision }, 201);
  assert.equal(noteReview.status, 'sent');
  assert.equal(articleWrites, writesBeforeNote + 2);
  assert.equal((await api('desk', path)).articles.filter((item: { kind: string; body: string }) =>
    item.kind === 'internal-note' && item.body.includes(wrongReceipt.body)).length, 1);
  console.log(JSON.stringify({ deskCommit: process.env.DESK_COMMIT, zammad: '7.3.1',
    smtpMessageReceived: true, mimePdfUnchanged: true, deskDownloadUnchanged: true, repeatKeptSingleMessage: true,
    recoveredUnknownFromArticleHistory: true, noSecondPost: true, recoveredMailCount: recoveredMails.length, directInternalNoteConfirmed: true,
    mismatched201ReferenceUnconfirmed: true, mismatched201RecoveredWithoutSecondPost: true }));
} catch (error) {
  console.error('Zammad-Probe fehlgeschlagen: ' + phase + '. ' +
    (error instanceof assert.AssertionError ? error.message : error instanceof Error ? error.name : 'Unbekannter Fehler'));
  process.exitCode = 1;
} finally {
  if (desk.exitCode === null) { desk.kill(); await desk.exited; }
  await proxy.stop(true);
}
