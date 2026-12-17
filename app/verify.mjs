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
export * from './src/lib/gearWorkshop.ts'
export * from './src/lib/gallery.ts'
export * from './src/lib/validator.ts'
export * from './src/lib/visualDirection.ts'
export * from './src/lib/workspace.ts'
export * from './src/lib/diff.ts'
export * from './src/lib/agentLoop.ts'`,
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

assert.equal(api.suggestedGalleryArt('做卡皮巴拉呼吸工具'), 'clay');
assert.equal(api.suggestedGalleryArt('不要插圖的卡皮巴拉工具'), undefined);
assert.equal(api.suggestedGalleryArt('做番茄鐘'), undefined);
const plainApp = { title:'卡皮巴拉', category:'tool', mainPy:api.link(api.seed), files:api.seed, sprites:[] };
assert.ok(api.validateGeneratedApp(plainApp, '卡皮巴拉呼吸').some(issue=>issue.level==='error' && issue.message.includes('gallery_art')));
assert.ok(!api.validateGeneratedApp(plainApp, '卡皮巴拉純文字呼吸').some(issue=>issue.message.includes('gallery_art')));

const localPixels = Array(48).fill('0'.repeat(44));
const customEntry = ['local_sample','測試素材',{'0':0x336699},localPixels];
globalThis.localStorage = {getItem:()=>JSON.stringify([customEntry])};
assert.equal(api.suggestedGalleryArt('使用 local_sample 製作卡皮巴拉'), 'local_sample');
const customUi=api.attachLocalArt('def draw():\n    gallery_art("local_sample",54,64)');
delete globalThis.localStorage;
assert.ok(api.galleryCode(customUi).includes('local_sample'));
assert.equal(api.attachLocalArt(customUi,customUi),customUi);
assert.equal(api.hasGalleryArt('# gallery_art("local_sample",54,64)'),false);
assert.equal(api.hasGalleryArt('gallery_art("forest",54,64)','clay'),false);
console.log('custom artwork survives project export and source replay');

const artRows=Array.from({length:4},(_,i)=>Array.from({length:16},(_,n)=>n===i?'.abccbbbcba...':'..aaabbbcccaaa..'));
const workshopArt=api.parseFrogArt(JSON.stringify({palette:{a:0x123456,b:0x234567,c:0x445566,d:0xffffff},poses:artRows}));
assert.ok(workshopArt.poses.every(rows=>rows.every(row=>row.length===16)));
assert.throws(()=>api.parseFrogArt(JSON.stringify({...workshopArt,poses:Array(4).fill(workshopArt.poses[0])})));
assert.ok(api.link(api.gearGame(workshopArt)).includes('screen.sprite_map'));
console.log('R7 pose normalization, distinctness and linking passed');

// R8 tests: diff engine, smart edit repair, loop guardrails, and multi-turn tool-calling agent loop
const lineDiff = api.computeLineDiff('a\nb\nc', 'a\nb2\nc\nd');
assert.equal(lineDiff.filter((l) => l.type === 'add').length, 2);
assert.equal(lineDiff.filter((l) => l.type === 'del').length, 1);
const wsDiff = api.computeWorkspaceDiff(api.seed, { ...api.seed, 'state.py': api.seed['state.py'].replace('score = 0', 'score = 99') });
assert.equal(wsDiff.length, 1);
assert.equal(wsDiff[0].file, 'state.py');

const exactEdit = api.applySmartEdit('x = 1\ny = 2\n', 'x = 1', 'x = 10');
assert.equal(exactEdit.ok, true);
assert.equal(exactEdit.repaired, false);
const repairedEdit = api.applySmartEdit('x = 1  \r\ny = 2\r\n', 'x = 1\ny = 2', 'x = 2\ny = 3');
assert.equal(repairedEdit.ok, true);
assert.equal(repairedEdit.repaired, true);
const ambiguousEdit = api.applySmartEdit('a = 1\na = 1\n', 'a = 1', 'a = 2');
assert.equal(ambiguousEdit.ok, false);

const guard = new api.ToolLoopGuardrail();
assert.equal(guard.checkBefore('edit_file', 'sig1').action, 'allow');
guard.recordResult('edit_file', 'sig1', false);
guard.recordResult('edit_file', 'sig1', false);
assert.equal(guard.checkBefore('edit_file', 'sig1').action, 'warn');
guard.recordResult('edit_file', 'sig1', false);
assert.equal(guard.checkBefore('edit_file', 'sig1').action, 'block');
for (let i = 0; i < 4; i++) guard.recordResult('read_file', 'r' + i, true);
assert.equal(guard.checkBefore('read_file', 'r4').action, 'warn');

const origFetch = globalThis.fetch;
let mockTurn = 0;
let verifyCalls = 0;
const mockResponses = [
  { tool_calls: [{ id: 'c1', function: { name: 'read_file', arguments: JSON.stringify({ file: 'state.py' }) } }] },
  { tool_calls: [{ id: 'c2', function: { name: 'edit_file', arguments: JSON.stringify({ file: 'state.py', before: 'score = 0', after: 'score = 1' }) } }] },
  { tool_calls: [{ id: 'c3', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R8 測試', summary: '測試按鈕' }) } }] },
  { tool_calls: [{ id: 'c4', function: { name: 'edit_file', arguments: JSON.stringify({ file: 'state.py', before: 'score = 1', after: 'score = 2' }) } }] },
  { tool_calls: [{ id: 'c5', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R8 測試', summary: '測試按鈕' }) } }] },
  { tool_calls: [{ id: 'c6', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R8 測試', category: 'game', summary: '測試按鈕', notes: 'OK' }) } }] },
];
globalThis.fetch = async () => {
  const choiceMsg = mockResponses[mockTurn++] ?? mockResponses[mockResponses.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const seedSnapshot = api.seed['state.py'];
  const r8Out = await api.runToolCodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-test-123456',
    prompt: '測試 R8 閉環',
    category: 'game',
    verifyWorkspace: async (files) => {
      verifyCalls++;
      if (verifyCalls === 1) return { ok: false, report: 'NameError: simulated error' };
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p };
    },
  });
  assert.equal(verifyCalls, 2);
  assert.ok(r8Out.steps.length >= 6);
  assert.equal(r8Out.diff[0].file, 'state.py');
  assert.match(r8Out.payload.files['state.py'], /score = 2/);
  assert.equal(api.seed['state.py'], seedSnapshot); // CoW isolation
  console.log('R8 diff, smart edit, guardrails, and multi-turn tool-calling agent tests passed');
} finally {
  globalThis.fetch = origFetch;
}
