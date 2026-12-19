import { readFileSync, writeFileSync } from 'node:fs';
import { trial, png } from './harness.mjs';
const L = new URL('../src/lib/', import.meta.url).pathname;
const ws = await import(L + 'workspace.ts'); const kit = await import(L + 'r9/spriteKit.ts'); const qa = await import(L + 'r9/visualQa.ts');
export async function buildExample(dir) {
  const files = {};
  for (const f of ['state.py', 'ui.py', 'input_handler.py', 'main.py']) files[f] = readFileSync(`examples/${dir}/${f}`, 'utf8').trimEnd();
  let block = '';
  try {
    const sprites = JSON.parse(readFileSync(`examples/${dir}/sprites.json`, 'utf8'));
    let ui = '';
    for (const sp of sprites) ui = kit.upsertSprite(ui, kit.buildSprite({ ...sp, variants: sp.alt }));
    block = ui.trimEnd();
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  files['ui.py'] = files['ui.py'].replace('#SPRITES', block);
  return files;
}
const dir = process.argv[2];
const files = await buildExample(dir);
writeFileSync(`examples/${dir}/built.json`, JSON.stringify(files));
const code = ws.link(files);
const r = await trial(code);
const m = qa.measureFrames(r.frames), s = qa.scoreVisual(m);
console.log(dir, r.error ?? 'PASS', 'kb', (new TextEncoder().encode(code).length/1024).toFixed(1), 'draws', r.stats?.maxDraws, 'sprites', r.stats?.maxSprites, 'shots', r.frames.length);
console.log(qa.metricsReport(m, s));
png(r.frames.slice(0, 6), `examples/${dir}/a.png`); png(r.frames.slice(6), `examples/${dir}/b.png`);
