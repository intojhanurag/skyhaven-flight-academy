// cdp.mjs for the real scenery: the real GPU (3D tiles are too slow in software; ANGLE=swiftshader for software), DPR=2 for sharp pictures,
// and no key or session in any printed line. Usage: URL=http://localhost:8080/ node real-cdp.mjs real-game.mjs
// The script default-exports async (page) => {...}; page = { eval(js), shot(name), wait(ms), key(code), logs }
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const OUT = process.env.OUT || path.dirname(new URL(import.meta.url).pathname);
const PORT = 10300 + Math.floor(Math.random() * 500);   // not the 9300 range of cdp.mjs: two checks at the same time must not get the same browser
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(path.join(os.tmpdir(), 'cdp-'))}`,
  ...(process.env.ANGLE === 'swiftshader' ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist']), `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required',
  ...(process.env.NOVSYNC ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), '--no-first-run', '--js-flags=--expose-gc', '--enable-precise-memory-info', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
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
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: +(process.env.DPR || 1), mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { speechSynthesis.speak = (u) => { setTimeout(() => u.onend && u.onend({}), Math.max(400, u.text.length * 55)); }; } catch {}" });   // tests are silent: the speech of the browser goes past --mute-audio
const page = {
  logs,
  wait: sleep,
  nav: (url) => send('Page.navigate', { url }),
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
  async click(x, y) { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
};
let code = 0;
try { const mod = await import(path.resolve(process.argv[2])); await mod.default(page); }
catch (e) { console.log('SCRIPT ERROR', e.message); code = 1; }
if (logs.length) console.log('--- console ---\n' + [...new Set(logs)].slice(0, 40).join('\n').replace(/([?&](?:key|session)=)[^&\s"']+/g, '$1…'));
ws.close(); chrome.kill();
process.exit(code);
