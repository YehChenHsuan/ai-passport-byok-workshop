import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const result = await build({
  stdin: {
    contents: `export * from './src/lib/flasher.ts'
export * from './src/lib/esp32Binary.ts'
export * from './src/lib/webUsbSerial.ts'
export * from './src/lib/timing.ts'
export * from './src/lib/studio.ts'
export * from './src/lib/gallery.ts'
export * from './src/lib/visualDirection.ts'
export * from './src/lib/workspace.ts'`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  write: false,
});
const api = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
);
const base = Uint8Array.from(readFileSync('public/bins/wifi-base.bin')).buffer;
const source = api.link(api.seed);
const { buffer, sha256 } = await api.packRoute1BMergedBin(base, source, {});
assert.equal(api.readBundle(buffer).code, source);
assert.equal((await api.inspectEsp32MergedBin(buffer, sha256)).valid, true);
assert.throws(() => api.patch(api.seed, api.seed));
assert.throws(() => api.readBundle(buffer.slice(0, -1)));
await assert.rejects(api.packRoute1BMergedBin(base, source, { 'main.py': new Uint8Array() }));
new DataView(buffer).setUint16(0x200006, 65, true);
assert.equal((await api.inspectEsp32MergedBin(buffer)).valid, false);
globalThis.window = globalThis;
let reads = 0,
  finish;
const transport = new api.PassportTransport({}, false);
transport.reader = {
  read() {
    reads++;
    return new Promise((r) => (finish = r));
  },
};
assert.equal((await transport.newRead(1, 5)).length, 0);
finish({ value: Uint8Array.of(5, 7), done: false });
assert.deepEqual([...(await transport.newRead(2, 500))], [5, 7]);
assert.equal(reads, 1);
let closed = false;
const device = {
  opened: true,
  open: async () => {},
  close: async () => {
    closed = true;
  },
  configuration: {
    interfaces: [
      { interfaceNumber: 0, alternates: [{ interfaceClass: 2 }] },
      {
        interfaceNumber: 1,
        alternates: [{ interfaceClass: 10, endpoints: [{ direction: 'in' }, { direction: 'out' }] }],
      },
    ],
  },
  claimInterface: async () => {
    throw Error('denied');
  },
};
await assert.rejects(new api.WebUsbSerialPort(device).open(), /denied/);
assert.ok(closed);
console.log('AIPB / patch / serial timeout / denied USB tests passed');

assert.throws(() => api.editSources(api.seed, [{ file: 'state.py', before: 'event', after: 'ambiguous' }]));
const edit = api.editSources(api.seed, [{ file: 'state.py', before: 'score = 0', after: 'score = 1' }]);
assert.equal(edit['main.py'], api.seed['main.py']);
assert.match(edit['state.py'], /score = 1/);
const regular = await api.packRoute1BMergedBin(base, api.link(edit), {});
const wireless = await (await api.wirelessBundle(regular.buffer)).arrayBuffer();
assert.equal(await api.computeSha256(wireless.slice(32)), Buffer.from(wireless.slice(0, 32)).toString('hex'));
assert.deepEqual(wireless.slice(32), regular.buffer.slice(0x200000));
console.log('exact patch and wireless format passed');

const sprite = new Uint8Array([1,0,1,0,0,0]);
const sprites = n => Object.fromEntries(Array.from({length:n},(_,i)=>[i+'.spr',sprite]));
await api.packRoute1BMergedBin(base,source,sprites(32));
await assert.rejects(api.packRoute1BMergedBin(base,source,sprites(33)),/32/);
await assert.rejects(api.packRoute1BMergedBin(base,'字'.repeat(11000),{}),/32/);
await assert.rejects(api.packRoute1BMergedBin(base,source,{},new Uint8Array(65537)),/64/);
const large = new Uint8Array(153604);
large.set([240,0,64,1]);
await assert.rejects(api.packRoute1BMergedBin(base,source,{a:large,b:large,c:large,d:large,e:large}),/像素/);
console.log('R3 cumulative budgets passed');

const clean=api.normalizeModules({'ui.py':'import time\nfrom passport_sdk import screen, audio\nimport os\nfrom passport_sdk import other\nscreen.text(1,2,"import time",0,1)\nscreen.flush()'});
assert.equal(clean['ui.py'],'import os\nfrom passport_sdk import other\nsafe_text(1,2,"import time",0,1)\npresent()');
assert.deepEqual(api.normalizeModules(clean),clean);
assert.throws(()=>api.patch(api.seed,Object.fromEntries(Object.entries(api.seed).map(([k,v])=>[k,v+'#']))));
assert.equal(api.patch(api.seed,{...api.seed,'ui.py':'def draw(): pass'})['ui.py'],'def draw(): pass');
assert.equal(api.homeShortcut(api.seed,'長按確認暫停'),api.seed);
assert.match(api.homeShortcut(api.seed,'長按確認回首頁')['main.py'],/_action == 'back'/);
console.log('R4 normalization, patch and home tests passed');

const pins=readFileSync('../firmware-base/official-bsp/components/bsp/include/bsp_pins.h','utf8');
assert.equal(Number(pins.match(/#define\s+BSP_BTN_LONG_PRESS_MS\s+(\d+)/)[1]),api.LONG_PRESS_MS);
console.log('R5 input timing matches BSP');

const rngLine = '    seed = (seed * 1103515245 + 12345) & 0x7fffffff';
const rngFixed = api.normalizeModules({'state.py':rngLine});
assert.equal(rngFixed['state.py'],'    seed = ((seed % 65536) * 109 + 1021) % 65536');
assert.deepEqual(api.normalizeModules(rngFixed),rngFixed);
assert.equal(api.normalizeModules({'state.py':'# '+rngLine})['state.py'],'# '+rngLine);

for(const [name,pattern] of api.directions) {
  for(const term of [name,...pattern.split('|')]) assert.ok(api.styleBrief('用'+term+'做計時器').includes('【'+name+'】'),term);
}
assert.equal(api.visualDirection('計時器'),'');
assert.equal(api.visualDirection('不要像素風'),'');
console.log('12 style prompts verified');

const imageSource = api.galleryCode('gallery_art("rail",54,64)');
assert.ok(imageSource.includes('screen.sprite_map') && imageSource.length < 3000);
assert.ok(!imageSource.includes('"forest"'));
assert.throws(() => api.galleryCode('gallery_art("bogus",54,64)'));
assert.throws(() => api.galleryCode('gallery_art("rail",0,0)\ngallery_art("forest",0,0)\ngallery_art("clay",0,0)'));

assert.ok(api.styleBrief('做一個番茄鐘').includes('瑞士極簡海報'));
assert.ok(api.styleBrief('做一個照顧寵物的遊戲').includes('黏土庭院'));
assert.ok(api.styleBrief('用浮世繪做番茄鐘').includes('【浮世木版】'));
assert.ok(!api.styleBrief('用浮世繪做番茄鐘').includes('瑞士極簡海報'));
console.log('automatic art direction and explicit style precedence passed');
