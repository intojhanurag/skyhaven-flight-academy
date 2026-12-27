// Skyhaven Flight Academy server. No dependencies.
// 1. Serves the game files.  2. Relays aircraft positions so friends on the same network fly together.
// Run: npm start   then open http://localhost:8080
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 8080);
// Optional Google Map Tiles key for real-world scenery: env GOOGLE_MAPS_KEY, or a line GOOGLE_MAPS_KEY=... in .env.local (never served as a file).
import { readFileSync, writeFileSync } from 'node:fs';
const MAPS_KEY = process.env.GOOGLE_MAPS_KEY || (() => { try { return (readFileSync(path.join(ROOT, '.env.local'), 'utf8').match(/^GOOGLE_MAPS_KEY=(.+)$/m) || [])[1]?.trim() || ''; } catch { return ''; } })();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webp': 'image/webp', '.m4a': 'audio/mp4', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.hdr': 'application/octet-stream', '.md': 'text/markdown; charset=utf-8' };

// ---- development only: many page loads share one Google root request (only root requests are billed; one opens a session of 3 hours).
// The page uses it with ?devroot=1. Never on Render or with NODE_ENV=production: there each player gets an own root straight from Google.
const DEV_ROOT = process.env.NODE_ENV !== 'production' && !process.env.RENDER;
const TILES = 'https://tile.googleapis.com', ROOT_MAX = +(process.env.TILES_ROOT_MAX || 20), COUNT_FILE = path.join(tmpdir(), 'skyhaven-tiles-roots');
let devRoot = null;   // { at, body: Promise<string> }
function devRootJson() {
  if (!devRoot || Date.now() - devRoot.at > 2.5 * 3600e3) { const e = devRoot = { at: Date.now(), body: fetchRoot() }; e.body.catch(() => { if (devRoot === e) devRoot = null; }); }
  return devRoot.body;
}
async function fetchRoot() {
  if (!MAPS_KEY) throw new Error('no key');
  let n = 0; try { n = +readFileSync(COUNT_FILE, 'utf8') || 0; } catch {}
  if (n >= ROOT_MAX) throw new Error('development root budget used up');
  writeFileSync(COUNT_FILE, String(++n));
  const r = await fetch(TILES + '/v1/3dtiles/root.json', { headers: { 'X-Goog-Api-Key': MAPS_KEY }, signal: AbortSignal.timeout(15000) }).catch(() => { throw new Error('network'); });
  console.log(`  [tiles] development root request ${n} of ${ROOT_MAX}: ${r.status}`);
  if (!r.ok) throw new Error('google ' + r.status);
  const json = await r.json();
  (function abs(t) { const c = t.content; if (c?.uri?.startsWith('/')) c.uri = TILES + c.uri; (t.children || []).forEach(abs); })(json.root);
  return JSON.stringify(json);
}

// ---- multiplayer relay (in memory)
const players = new Map();   // id -> { name, type, s, t, slot }
const chat = [];             // { n, name, text }
let chatN = 0;
const MAX_PLAYERS = 12;

function mp(body) {
  const now = Date.now();
  for (const [id, p] of players) if (now - p.t > 6000) players.delete(id);
  const id = String(body.id || '').slice(0, 24);
  if (!id) return { error: 'no id' };
  let me = players.get(id);
  if (!me) {
    if (players.size >= MAX_PLAYERS) return { error: 'full' };
    const used = new Set([...players.values()].map((p) => p.slot));
    let slot = 0; while (used.has(slot)) slot++;
    me = { slot };
    players.set(id, me);
  }
  me.t = now;
  me.name = String(body.name || 'Pilot').slice(0, 16);
  me.type = body.type === 'a320' ? 'a320' : 'c172';
  if (Array.isArray(body.s) && body.s.length <= 16 && body.s.every((v) => typeof v === 'number' && Number.isFinite(v))) me.s = body.s;
  if (typeof body.msg === 'string' && body.msg.trim()) {
    chat.push({ n: ++chatN, name: me.name, text: body.msg.trim().slice(0, 120) });
    if (chat.length > 40) chat.shift();
  }
  const since = +body.since || 0;
  return {
    slot: me.slot,
    players: [...players].filter(([k, p]) => k !== id && p.s).map(([k, p]) => ({ id: k, name: p.name, type: p.type, s: p.s })),
    chat: chat.filter((c) => c.n > since),
    chatN,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/mp' && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 4096) { res.writeHead(413).end(); return; } }
      let out;
      try { out = mp(JSON.parse(raw)); } catch { out = { error: 'bad json' }; }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(out));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/config.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ mapsKey: MAPS_KEY })); return; }
    if (DEV_ROOT && rel === '/tiles/root.json') {
      try { const body = await devRootJson(); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(body); }
      catch (e) { console.log('  [tiles] ' + e.message); res.writeHead(503, { 'Content-Type': 'application/json' }).end('{}'); }
      return;
    }
    if (rel.split('/').some((seg) => seg.startsWith('.'))) { res.writeHead(404).end('Not found'); return; }   // no dotfiles (.env.local, .work, .git)
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end('Forbidden'); return; }
    const st = await stat(file).catch(() => null);
    if (!st || !st.isFile()) { res.writeHead(404).end('Not found'); return; }
    // the browser keeps a file and asks again each time: no change = 304 with no body
    const tag = `"${st.size}-${Math.floor(st.mtimeMs)}"`;
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-cache' }).end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag });
    if (req.method === 'HEAD') { res.end(); return; }
    res.end(await readFile(file));
  } catch (e) {
    if (!res.headersSent) res.writeHead(500);   // after the headers are sent, writeHead throws and stops the server
    res.end();
  }
});

// Render's free plan stops the server after 15 minutes with no visitor, and the next visitor can get "502".
// On Render the server asks for its own public address every 10 minutes, from 05:30 to 00:30 India time (00:00 to 19:00 UTC).
// At night it sleeps: the free plan has 750 server hours each month for the full account. The job keep-awake.yml wakes it in the morning.
const SELF = process.env.RENDER_EXTERNAL_URL;
if (SELF) setInterval(() => { if (new Date().getUTCHours() < 19) fetch(SELF + '/config.json').catch(() => {}); }, 10 * 60e3);
process.on('SIGTERM', () => process.exit(0));   // stop at once when the host stops the server

server.listen(PORT, () => {
  console.log('\n  SKYHAVEN FLIGHT ACADEMY is running.\n');
  console.log(`  You:      http://localhost:${PORT}`);
  for (const list of Object.values(networkInterfaces())) {
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) console.log(`  Friends:  http://${n.address}:${PORT}   (same Wi-Fi)`);
  }
  console.log('\n  Press Ctrl+C to stop.\n');
});
