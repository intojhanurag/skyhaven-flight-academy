// Reads the <animation> blocks of a FlightGear model XML file (all values stay in FlightGear axes: x aft, y right, z up, metres).
import fs from 'node:fs'; import path from 'node:path';
const node = (s) => { // tiny XML tree: enough for PropertyList files
  const root = { tag: '', kids: [], text: '' }, st = [root]; s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  for (const m of s.matchAll(/<(\/?)([\w.-]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const top = st[st.length - 1];
    if (m[5] !== undefined) { top.text += m[5]; continue; }
    if (m[1]) { st.pop(); continue; }
    const n = { tag: m[2], kids: [], text: '', inc: m[3].match(/include="([^"]*)"/)?.[1] }; top.kids.push(n); if (!m[4]) st.push(n);
  }
  return root;
};
const get = (n, t) => n.kids.find((k) => k.tag === t), all = (n, t) => n.kids.filter((k) => k.tag === t);
const val = (n, t) => get(n, t)?.text.trim();
const num = (n, t) => { const v = val(n, t); return v === undefined ? undefined : +v; };
const xyz = (n, a, b, c) => n && [a, b, c].map((t) => num(n, t) ?? 0);
export function readAnims(file) {
  const root = node(fs.readFileSync(file, 'utf8')).kids.find((k) => k.tag === 'PropertyList');
  return all(root, 'animation').map((a) => {
    const ax = get(a, 'axis'), o = { type: val(a, 'type'), objs: all(a, 'object-name').map((k) => k.text.trim()), name: val(a, 'name'), prop: val(a, 'property') };
    if (ax) {
      if (get(ax, 'x1-m')) { o.p1 = xyz(ax, 'x1-m', 'y1-m', 'z1-m'); o.p2 = xyz(ax, 'x2-m', 'y2-m', 'z2-m'); }
      else if (get(ax, 'object-name')) o.axisObj = val(ax, 'object-name'); else o.axis = xyz(ax, 'x', 'y', 'z');
    }
    const c = get(a, 'center'); if (c) o.center = xyz(c, 'x-m', 'y-m', 'z-m');
    for (const k of ['factor', 'offset-deg', 'offset-m', 'min-deg', 'max-deg', 'min-m', 'max-m', 'starting-position-deg']) { const v = num(a, k); if (v !== undefined) o[k] = v; }
    let it = get(a, 'interpolation'); if (it?.inc) it = node(fs.readFileSync(path.join(path.dirname(file), it.inc), 'utf8')).kids.find((k) => k.tag === 'PropertyList'); if (it) o.table = all(it, 'entry').map((e) => [num(e, 'ind'), num(e, 'dep')]);
    for (const [k, q] of [['target-center', 'target'], ['slave-center', 'elbow']]) { const n = get(a, k); if (n) o[q] = xyz(n, 'x-m', 'y-m', 'z-m'); }
    for (const [k, q] of [['lock-axis', 'lock']]) { const n = get(a, k); if (n) o[q] = xyz(n, 'x', 'y', 'z'); }
    for (const [k, q] of [['target-name', 'targetName'], ['slave-name', 'slaveName']]) { const v = val(a, k); if (v) o[q] = v; }
    if (get(a, 'condition')) o.cond = JSON.stringify(get(a, 'condition'), (k, v) => (k === 'text' ? v.trim() || undefined : Array.isArray(v) && !v.length ? undefined : v));
    if (get(a, 'expression')) o.expr = JSON.stringify(get(a, 'expression'), (k, v) => (k === 'text' ? v.trim() || undefined : Array.isArray(v) && !v.length ? undefined : v));
    return o;
  });
}
if (process.argv[1].endsWith('fgxml.mjs')) for (const a of readAnims(process.argv[2])) if (new RegExp(process.argv[3] || '.').test(JSON.stringify(a))) console.log(JSON.stringify(a));
