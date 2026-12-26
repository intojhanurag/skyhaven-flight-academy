// Builds the land away from the main thread, so that the picture never stops. Jobs: see `jobs`. No THREE here.
import { buildPatch, depthMap, Land } from './world-land.js';

let land = null;
const jobs = {
  patch: ([X, Z]) => ({ tiles: buildPatch(X, Z), depth: depthMap(X) }),
  land: () => { land = new Land(); return { chunks: land.lampChunks(), bridge: land.bridge(), towns: land.out.towns }; },
  lamps: ([X, Z]) => land.lampMap(X, Z),
  tile: ([i, j]) => land.tile(i, j),
};
function buffers(o, list = []) {
  if (ArrayBuffer.isView(o)) list.push(o.buffer); else if (o && typeof o === 'object') for (const k in o) buffers(o[k], list);
  return list;
}
onmessage = ({ data: [id, job, args] }) => { const r = jobs[job](args); postMessage([id, r], buffers(r)); };
