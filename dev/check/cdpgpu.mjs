// Browser checks. Start the game first (npm start), then: npm run test:browser  (needs Google Chrome on macOS)
// Tiny headless-Chrome driver (no dependencies). Usage: node cdp.mjs <script.mjs>
// The script default-exports async (page) => {...}; page = { eval(js), shot(name), wait(ms), key(code), logs }
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const OUT = process.env.OUT || path.dirname(new URL(import.meta.url).pathname);
const PORT = 9300 + Math.floor(Math.random() * 500);
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
const profile = mkdtempSync(path.join(os.tmpdir(), 'cdp-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required',
  '--no-first-run', '--mute-audio', ...(process.env.NOVSYNC ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), 'about:blank'], { stdio: 'ignore' });
// The browser must die with this script: normal end, error, Ctrl-C, a closed terminal. The small shell loop is for the case that this script itself is killed with -9.
const stop = () => { try { chrome.kill('SIGKILL'); } catch {} try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} };
process.on('exit', stop); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1));
spawn('/bin/sh', ['-c', 'while kill -0 "$0" 2>/dev/null; do sleep 2; done; kill -9 "$1" 2>/dev/null', String(process.pid), String(chrome.pid)], { detached: true, stdio: 'ignore' }).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); target = l.find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(200); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = (m) => {
  const j = JSON.parse(m.data);
  if (j.id && pend.has(j.id)) { pend.get(j.id)(j); pend.delete(j.id); }
  if (j.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(j.params.type)) logs.push(`[${j.params.type}] ` + j.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  if (j.method === 'Runtime.exceptionThrown') { const d = j.params.exceptionDetails; logs.push(`[EXC] ${d.exception?.description || d.text} @ ${d.url || ''}:${d.lineNumber}`); }
  if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') logs.push(`[log] ${j.params.entry.text} ${j.params.entry.url || ''}`);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { speechSynthesis.speak = (u) => { setTimeout(() => u.onend && u.onend({}), Math.max(400, u.text.length * 55)); }; } catch {}" });   // tests are silent: the speech of the browser goes past --mute-audio
const page = {
  logs,
  wait: sleep,
  send,
  async goto(url) { await send('Page.navigate', { url }); await sleep(1500); },
  async eval(js) {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${js}})()`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) { const d = r.result.exceptionDetails; throw new Error('eval: ' + (d.exception?.description || d.text)); }
    return r.result?.result?.value;
  },
  async shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); const f = path.join(OUT, name + '.png'); writeFileSync(f, Buffer.from(r.result.data, 'base64')); return f; },
  async key(code, key = code, ms = 60) { await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key }); await sleep(ms); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key }); },
  async click(x, y) { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
};
let code = 0;
try { const mod = await import(path.resolve(process.argv[2])); await mod.default(page); }
catch (e) { console.log('SCRIPT ERROR', e.message); code = 1; }
finally { ws.close(); stop(); }
if (logs.length) console.log('--- console ---\n' + [...new Set(logs)].slice(0, 40).join('\n'));
process.exit(code);
