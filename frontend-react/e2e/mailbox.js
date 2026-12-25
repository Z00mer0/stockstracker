// Podstawiony dostawca poczty (MAIL_API w playwright.config.js). GET /?to=adres zwraca wiadomości do tej osoby.
// Pierwsza wiadomość na adres „awaria…” kończy się błędem.
import http from 'node:http';

const inbox = [], failed = new Set();
http.createServer((req, res) => {
  if (req.method === 'GET') { const to = new URL(req.url, 'http://x').searchParams.get('to'); res.end(JSON.stringify(inbox.filter(m => m.to === to))); return; }
  let body = '';
  req.on('data', c => { body += c; }).on('end', () => {
    const m = JSON.parse(body), to = m.to[0].email;
    if (to.startsWith('awaria') && !failed.has(to)) { failed.add(to); res.statusCode = 500; res.end('{}'); return; }
    inbox.push({ to, subject: m.subject, text: m.textContent, files: (m.attachment || []).map(f => ({ name: f.name, text: Buffer.from(f.content, 'base64').toString() })) });
    res.statusCode = 201; res.end('{}');
  });
}).listen(8798, '127.0.0.1');
