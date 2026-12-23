import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { openDb, UserError } from './db.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILES = {
  '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'],
  '/calc.js': ['calc.js', 'text/javascript'], '/styles.css': ['styles.css', 'text/css'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  ...Object.fromEntries(['logo.png', 'logo-light.png', 'icon-192.png', 'icon-512.png'].map((f) => [`/${f}`, [f, 'image/png']])),
};
const LOCAL = ['127.0.0.1', 'localhost', '::1'];
const sha = (s) => createHash('sha256').update(s).digest();

export function createApp(db, { email = '', password = '' } = {}) {
  let failures = [];
  const token = (req) => /(?:^|; )sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
  const key = (sid) => sha(`${sid}:${email}:${password}`).toString('hex');
  const signedIn = (req) => !password || (!!token(req) && db.hasSession(key(token(req))));

  async function body(req) {
    // JSON only: a form on another website cannot send this type without permission.
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new UserError('Expected JSON');
    let text = '';
    for await (const chunk of req) if ((text += chunk).length > 200_000) throw new UserError('Too much data');
    try { return JSON.parse(text); } catch { throw new UserError('Invalid JSON'); }
  }

  return http.createServer(async (req, res) => {
    const send = (code, data, type = 'application/json') => {
      res.writeHead(code, {
        'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`,
        'Cache-Control': type.startsWith('image/') ? 'public, max-age=86400' : 'no-store', 'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    try {
      // Without a password only this computer may ask; checking Host stops DNS rebinding.
      const host = (req.headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
      if (!password && !LOCAL.includes(host)) return send(403, { error: 'Set APP_PASSWORD to open this from another address' });
      const { pathname } = new URL(req.url, 'http://x');

      if (req.method === 'GET' && Object.hasOwn(FILES, pathname)) {
        const [file, type] = FILES[pathname];
        return send(200, await readFile(join(ROOT, 'public', file)), type);
      }
      if (pathname === '/api/login' && req.method === 'POST') {
        failures = failures.filter((t) => t > Date.now() - 15 * 60_000);
        if (failures.length >= 10) return send(429, { error: 'Too many attempts. Try again in 15 minutes.' });
        const given = await body(req);
        const same = (a, b) => timingSafeEqual(sha(String(a ?? '')), sha(b));
        const emailOk = !email || same(String(given?.email ?? '').trim().toLowerCase(), email.toLowerCase());
        if (!password || !same(given?.password, password) || !emailOk) {
          failures.push(Date.now());
          return send(401, { error: 'Wrong email or password' });
        }
        const sid = randomBytes(32).toString('hex');
        db.addSession(key(sid), Date.now() + 7 * 864e5);
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`);
        return send(200, { ok: true });
      }
      if (!pathname.startsWith('/api/')) return send(404, { error: 'Not found' });
      if (!signedIn(req)) return send(401, { error: 'Sign in first' });
      if (pathname === '/api/logout' && req.method === 'POST') { if (token(req)) db.endSession(key(token(req))); return send(200, { ok: true }); }
      if (pathname === '/api/state' && req.method === 'GET') return send(200, { ...db.state(), locked: !!password });

      const m = /^\/api\/([a-z]+)(?:\/([\w]+))?$/.exec(pathname);
      if (!m) return send(404, { error: 'Not found' });
      const [, table, ref] = m;
      const id = Number(ref);
      if (req.method === 'POST' && !ref) return send(201, { id: db.insert(table, await body(req)) });
      if (req.method === 'PUT' && table === 'settings') { db.setSetting(ref, (await body(req))?.value); return send(200, { ok: true }); }
      if (req.method === 'PUT' && Number.isSafeInteger(id)) { db.update(table, id, await body(req)); return send(200, { ok: true }); }
      if (req.method === 'DELETE' && Number.isSafeInteger(id)) { db.remove(table, id); return send(200, { ok: true }); }
      return send(405, { error: 'Not allowed' });
    } catch (e) {
      if (e instanceof UserError) return send(400, { error: e.message });
      if (/FOREIGN KEY/.test(e.message)) return send(400, { error: 'That project or client no longer exists' });
      console.error(e);
      return send(500, { error: 'Something went wrong. Check the server window.' });
    }
  });
}

export function start() {
  // Sign-in details live in .env, which git ignores because this repo is public.
  if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
  const { PORT = 4600, HOST = '127.0.0.1', APP_EMAIL: email = '', APP_PASSWORD: password = '', DB_PATH = join(ROOT, 'data', 'accounts.db') } = process.env;
  if (!LOCAL.includes(HOST) && !password) {
    console.error('Refusing to open to the network without a password. Set APP_PASSWORD first.');
    process.exit(1);
  }
  const db = openDb(DB_PATH);
  db.backup(join(DB_PATH, '..', 'backups'));
  createApp(db, { email, password }).listen(PORT, HOST, () => console.log(`Accounts is running at http://localhost:${PORT}`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) start();
