// Browser checks. Start the game first (npm start), then: npm run test:browser  (needs Google Chrome on macOS)
// Tiny headless-Chrome driver (no dependencies). Usage: node cdp.mjs <script.mjs>
// The script default-exports async (page) => {...}; page = { eval(js), shot(name), wait(ms), key(code), logs }
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const OUT = process.env.OUT || path.dirname(new URL(import.meta.url).pathname);
const PORT = 9300 + Math.floor(Math.random() * 500);
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(path.join(os.tmpdir(), 'cdp-'))}`,
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required',
  '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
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
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { speechSynthesis.speak = (u) => { setTimeout(() => u.onend && u.onend({}), Math.max(400, u.text.length * 55)); }; } catch {}" });   // tests are silent: the speech of the browser goes past --mute-audio
await send('Emulation.setFocusEmulationEnabled', { enabled: true });   // a covered window or a locked screen must not stop the pictures
const page = {
  logs, send,   // send: a raw DevTools command (flights-ui.mjs changes the window size and the clock)
  wait: sleep,
  async goto(url) {   // wait until the simulator is up (a busy machine can need 30 s), not a fixed time
    await send('Page.navigate', { url }); await sleep(1500);
    for (let i = 0; i < 240; i++) { const r = await send('Runtime.evaluate', { expression: "!!window.__sim && !document.querySelector('#loading:not(.out)')", returnByValue: true }); if (r.result?.result?.value) break; await sleep(500); }
  },
  async eval(js) {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${js}})()`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) { const d = r.result.exceptionDetails; throw new Error('eval: ' + (d.exception?.description || d.text)); }
    return r.result?.result?.value;
  },
  async shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); const f = path.join(OUT, name + '.png'); writeFileSync(f, Buffer.from(r.result.data, 'base64')); return f; },
  async key(code, key = code, ms = 60) { await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key }); await sleep(ms); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key }); },
  async size(w, h) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); },
  async click(x, y) { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
};
let code = 0;
try { const mod = await import(path.resolve(process.argv[2])); await mod.default(page); }
catch (e) { console.log('SCRIPT ERROR', e.message); code = 1; }
if (logs.length) console.log('--- console ---\n' + [...new Set(logs)].slice(0, 40).join('\n'));
ws.close(); chrome.kill();
process.exit(code);
