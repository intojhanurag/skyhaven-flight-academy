// Minimal AC3D (.ac) reader. Returns flat list of poly objects in FILE space (AC3D is Y up; FlightGear maps it to aircraft axes).
import fs from 'node:fs';
const unq = (s) => s.trim().replace(/^"|"$/g, '');
export function readAC(file) {
  const L = fs.readFileSync(file, 'latin1').split(/\r?\n/); let p = 0;
  if (!L[p++].startsWith('AC3D')) throw new Error('not AC3D ' + file);
  const mats = [], objs = [];
  while (L[p]?.startsWith('MATERIAL')) {
    const m = L[p++], nm = m.match(/"([^"]*)"/)[1], n = (k, c) => m.split(new RegExp(`\\s${k}\\s+`))[1].trim().split(/\s+/).slice(0, c).map(Number);
    mats.push({ name: nm, rgb: n('rgb', 3), emis: n('emis', 3), spec: n('spec', 3), shi: n('shi', 1)[0], trans: n('trans', 1)[0] });
  }
  const obj = (parent) => {
    const kind = L[p++].split(/\s+/)[1], o = { kind, name: '', parent, loc: [0, 0, 0], rot: null, tex: '', rep: [1, 1], off: [0, 0], crease: 45, v: [], s: [] };
    for (;;) {
      const l = L[p], w = l.split(/\s+/);
      if (w[0] === 'name') { o.name = unq(l.slice(5)); p++; }
      else if (w[0] === 'data') { p += 1; let n = +w[1]; while (n > 0) n -= L[p++].length + 1; }
      else if (w[0] === 'texture') { o.tex = unq(l.slice(8)); p++; }
      else if (w[0] === 'texrep') { o.rep = [+w[1], +w[2]]; p++; }
      else if (w[0] === 'texoff') { o.off = [+w[1], +w[2]]; p++; }
      else if (w[0] === 'crease') { o.crease = +w[1]; p++; }
      else if (w[0] === 'loc') { o.loc = w.slice(1, 4).map(Number); p++; }
      else if (w[0] === 'rot') { o.rot = w.slice(1, 10).map(Number); p++; }
      else if (w[0] === 'numvert') { p++; for (let i = 0; i < +w[1]; i++) o.v.push(L[p++].trim().split(/\s+/).slice(0, 3).map(Number)); }
      else if (w[0] === 'numsurf') {
        p++;
        for (let i = 0; i < +w[1]; i++) {
          const s = { flags: parseInt(L[p++].split(/\s+/)[1], 16), mat: 0, refs: [] };
          if (L[p].startsWith('mat ')) s.mat = +L[p++].split(/\s+/)[1];
          const n = +L[p++].split(/\s+/)[1];
          for (let k = 0; k < n; k++) { const r = L[p++].trim().split(/\s+/).map(Number); s.refs.push(r); }
          o.s.push(s);
        }
      } else if (w[0] === 'kids') { p++; if (kind === 'poly') objs.push(o); o.world = abs(o); for (let i = 0; i < +w[1]; i++) obj(o); return; }
      else p++;
      if (p >= L.length) return;
    }
  };
  // absolute transform: v' = parent(rot * v + loc)
  const abs = (o) => { const pt = o.parent?.world; return (v) => { let q = v; if (o.rot) { const r = o.rot; q = [v[0] * r[0] + v[1] * r[3] + v[2] * r[6], v[0] * r[1] + v[1] * r[4] + v[2] * r[7], v[0] * r[2] + v[1] * r[5] + v[2] * r[8]]; } q = [q[0] + o.loc[0], q[1] + o.loc[1], q[2] + o.loc[2]]; return pt ? pt(q) : q; }; };
  while (L[p]?.startsWith('OBJECT')) obj(null);
  for (const o of objs) o.v = o.v.map(o.world);
  return { mats, objs };
}
export const bbox = (o) => { const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; for (const v of o.v) for (let i = 0; i < 3; i++) { a[i] = Math.min(a[i], v[i]); b[i] = Math.max(b[i], v[i]); } return [a, b]; };
if (process.argv[2] && process.argv[1].endsWith('ac3d.mjs')) {
  const { mats, objs } = readAC(process.argv[2]);
  console.log(mats.map((m, i) => i + ':' + m.name + ' ' + m.rgb + ' t' + m.trans).join('\n'));
  for (const o of objs) { const [a, b] = bbox(o), f = (q) => q.map((x) => x.toFixed(2)).join(','); console.log(o.name, '|', o.s.reduce((n, s) => n + s.refs.length - 2, 0), o.tex, [...new Set(o.s.map((s) => s.mat))].join('/'), 'fl' + [...new Set(o.s.map((s) => s.flags.toString(16)))].join('/'), 'cr' + o.crease, f(a), f(b), o.parent?.name && o.parent.name !== 'world' ? '<' + o.parent.name : ''); }
}
