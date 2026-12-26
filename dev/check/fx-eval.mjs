// EVAL='js returning a string' : runs it in the harness page and prints it.
export default async (p) => {
  await p.nav((process.env.URL || 'http://localhost:8113/') + 'dev/test-effects.html?t=0');
  for (let i = 0; i < 240 && !(await p.eval('return !!window.__ready')); i++) await p.wait(500);
  await p.wait(1200); console.log(await p.eval(`document.body.className='clean'; const F=window.__fx; ${process.env.EVAL}`)); if (process.env.SHOT) console.log(await p.shot(process.env.SHOT));
};
