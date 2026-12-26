// One screenshot. URL=http://localhost:8080/ OUT=/abs/dir NAME=home W=1440 H=900 JS="code to run first" WAIT=1500 node cdp.mjs one.mjs
import { mkdirSync } from 'node:fs';
export default async (p) => {
  if (process.env.OUT) mkdirSync(process.env.OUT, { recursive: true });
  await p.goto(process.env.URL || 'http://localhost:8080/'); await p.wait(3000);
  if (process.env.JS) console.log('js →', JSON.stringify(await p.eval(process.env.JS)));
  await p.wait(+(process.env.WAIT || 1500));
  console.log(await p.shot(process.env.NAME || 'shot'));
};
