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
export * from './src/lib/agentLoop.ts'
export * from './src/lib/r9/skills.ts'
export * from './src/lib/r9/examples.ts'
export * from './src/lib/r9/spriteKit.ts'
export * from './src/lib/r9/visualQa.ts'
export * from './src/lib/r9/r9Agent.ts'
export * from './src/lib/r9/assetCatalog.ts'
export * from './src/lib/r9/pythonLint.ts'
export * from './src/lib/r9/parityScore.ts'`,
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
  open: async () => { },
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

const sprite = new Uint8Array([1, 0, 1, 0, 0, 0]);
const sprites = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + '.spr', sprite]));
await api.packRoute1BMergedBin(base, source, sprites(32));
await assert.rejects(api.packRoute1BMergedBin(base, source, sprites(33)), /32/);
await assert.rejects(api.packRoute1BMergedBin(base, '字'.repeat(11000), {}), /32/);
await assert.rejects(api.packRoute1BMergedBin(base, source, {}, new Uint8Array(65537)), /64/);
const large = new Uint8Array(153604);
large.set([240, 0, 64, 1]);
await assert.rejects(api.packRoute1BMergedBin(base, source, { a: large, b: large, c: large, d: large, e: large }), /像素/);
console.log('R3 cumulative budgets passed');

const clean = api.normalizeModules({ 'ui.py': 'import time\nfrom passport_sdk import screen, audio\nimport os\nfrom passport_sdk import other\nscreen.text(1,2,"import time",0,1)\nscreen.flush()' });
assert.equal(clean['ui.py'], 'import os\nfrom passport_sdk import other\nsafe_text(1,2,"import time",0,1)\npresent()');
assert.deepEqual(api.normalizeModules(clean), clean);
assert.throws(() => api.patch(api.seed, Object.fromEntries(Object.entries(api.seed).map(([k, v]) => [k, v + '#']))));
assert.equal(api.patch(api.seed, { ...api.seed, 'ui.py': 'def draw(): pass' })['ui.py'], 'def draw(): pass');
assert.equal(api.homeShortcut(api.seed, '長按確認暫停'), api.seed);
assert.match(api.homeShortcut(api.seed, '長按確認回首頁')['main.py'], /_action == 'back'/);
console.log('R4 normalization, patch and home tests passed');

const pins = readFileSync('../firmware-base/official-bsp/components/bsp/include/bsp_pins.h', 'utf8');
assert.equal(Number(pins.match(/#define\s+BSP_BTN_LONG_PRESS_MS\s+(\d+)/)[1]), api.LONG_PRESS_MS);
console.log('R5 input timing matches BSP');

const rngLine = '    seed = (seed * 1103515245 + 12345) & 0x7fffffff';
const rngFixed = api.normalizeModules({ 'state.py': rngLine });
assert.equal(rngFixed['state.py'], '    seed = ((seed % 65536) * 109 + 1021) % 65536');
assert.deepEqual(api.normalizeModules(rngFixed), rngFixed);
assert.equal(api.normalizeModules({ 'state.py': '# ' + rngLine })['state.py'], '# ' + rngLine);

for (const [name, pattern] of api.directions) {
  for (const term of [name, ...pattern.split('|')]) assert.ok(api.styleBrief('用' + term + '做計時器').includes('【' + name + '】'), term);
}
assert.equal(api.visualDirection('計時器'), '');
assert.equal(api.visualDirection('不要像素風'), '');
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
const plainApp = { title: '卡皮巴拉', category: 'tool', mainPy: api.link(api.seed), files: api.seed, sprites: [] };
assert.ok(api.validateGeneratedApp(plainApp, '卡皮巴拉呼吸').some(issue => issue.level === 'error' && issue.message.includes('gallery_art')));
assert.ok(!api.validateGeneratedApp(plainApp, '卡皮巴拉純文字呼吸').some(issue => issue.message.includes('gallery_art')));

const localPixels = Array(48).fill('0'.repeat(44));
const customEntry = ['local_sample', '測試素材', { '0': 0x336699 }, localPixels];
globalThis.localStorage = { getItem: () => JSON.stringify([customEntry]) };
assert.equal(api.suggestedGalleryArt('使用 local_sample 製作卡皮巴拉'), 'local_sample');
const customUi = api.attachLocalArt('def draw():\n    gallery_art("local_sample",54,64)');
delete globalThis.localStorage;
assert.ok(api.galleryCode(customUi).includes('local_sample'));
assert.equal(api.attachLocalArt(customUi, customUi), customUi);
assert.equal(api.hasGalleryArt('# gallery_art("local_sample",54,64)'), false);
assert.equal(api.hasGalleryArt('gallery_art("forest",54,64)', 'clay'), false);
console.log('custom artwork survives project export and source replay');

const artRows = Array.from({ length: 4 }, (_, i) => Array.from({ length: 16 }, (_, n) => n === i ? '.abccbbbcba...' : '..aaabbbcccaaa..'));
const workshopArt = api.parseFrogArt(JSON.stringify({ palette: { a: 0x123456, b: 0x234567, c: 0x445566, d: 0xffffff }, poses: artRows }));
assert.ok(workshopArt.poses.every(rows => rows.every(row => row.length === 16)));
assert.throws(() => api.parseFrogArt(JSON.stringify({ ...workshopArt, poses: Array(4).fill(workshopArt.poses[0]) })));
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

// R9 tests: skills, isomorphic-different examples, spriteKit (silhouette + DSL), visualQa, and r9Agent
const skillList = api.listSkillSummaries();
assert.equal(skillList.length, 5);
for (const s of skillList) {
  const full = api.getSkill(s.name);
  assert.ok(full && full.content.length <= 1200, 'Skill too long: ' + s.name);
}

const exList = api.listExampleSummaries();
assert.equal(exList.length, 4);
assert.equal(new Set(exList.map((e) => e.coreLoop)).size, 4);

const silSpr = api.buildSprite({
  name: 'cat',
  mode: 'silhouette',
  palette: 'sunset',
  width: 8,
  height: 8,
  rows: ['........', '..AAAA..', '.AAAAAA.', '.AABAAA.', '..AAAA..'],
});
assert.ok(silSpr.rows.some((r) => r.includes('O')));
assert.ok(silSpr.rows.some((r) => r.includes('H')));
assert.match(silSpr.pythonSnippet, /screen\.sprite_map/);

const dslSpr = api.buildSprite({
  name: 'ship',
  mode: 'dsl',
  palette: 'neon',
  width: 12,
  height: 12,
  ops: [
    { op: 'ellipse', cx: 6, cy: 6, rx: 3, ry: 3, c: 'A' },
    { op: 'rect', x: 5, y: 2, w: 2, h: 3, c: 'C' },
  ],
});
assert.ok(dslSpr.rows.some((r) => r.includes('O')));

assert.equal(api.evaluateVisualQa(undefined).passed, false);
const blackData = new Uint8ClampedArray(480 * 320 * 4);
assert.equal(api.evaluateVisualQa({ width: 480, height: 320, data: blackData }).passed, false);

const richData = new Uint8ClampedArray(480 * 320 * 4);
for (let y = 0; y < 320; y++) {
  for (let x = 0; x < 480; x++) {
    const idx = (y * 480 + x) * 4;
    richData[idx] = (y * 2) & 255;
    richData[idx + 1] = x < 240 ? (x & 255) : ((x + 90) & 255);
    richData[idx + 2] = ((x + y) % 200) + 30;
    richData[idx + 3] = 255;
  }
}
const richQa = api.evaluateVisualQa({ width: 480, height: 320, data: richData });
assert.equal(richQa.passed, true);
assert.ok(richQa.score >= 85);

let r9Turn = 0;
const r9Mocks = [
  { tool_calls: [{ id: 'r1', function: { name: 'update_plan', arguments: JSON.stringify({ core_loop: 'action_dodge', key_mapping: 'UP/DOWN 閃避', fail_condition: '撞到隕石', steps: ['寫 state', '驗證'] }) } }] },
  { tool_calls: [{ id: 'r2', function: { name: 'read_skill', arguments: JSON.stringify({ name: 'art-direction' }) } }] },
  { tool_calls: [{ id: 'r3', function: { name: 'make_sprite', arguments: JSON.stringify({ name: 'hero', mode: 'dsl', palette: 'ocean', width: 10, height: 10, ops: [{ op: 'ellipse', cx: 5, cy: 5, rx: 3, ry: 3, c: 'A' }] }) } }] },
  { tool_calls: [{ id: 'r4', function: { name: 'edit_file', arguments: JSON.stringify({ file: 'state.py', before: 'score = 0', after: 'score = 5' }) } }] },
  { tool_calls: [{ id: 'r5', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9 測試', summary: '閃避遊戲' }) } }] },
  { tool_calls: [{ id: 'r6', function: { name: 'look_at_screen', arguments: '{}' } }] },
  { tool_calls: [{ id: 'r7', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9 測試', category: 'game', summary: '閃避遊戲', notes: 'OK' }) } }] },
];
globalThis.fetch = async () => {
  const choiceMsg = r9Mocks[r9Turn++] ?? r9Mocks[r9Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 12, completion_tokens: 8 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r9Out = await api.runR9CodingAgent({
    config: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', rememberKey: false },
    apiKey: 'sk-r9-test-1234',
    prompt: '製作 R9 閃避測試',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.ok(r9Out.qa && r9Out.qa.passed);
  assert.match(r9Out.payload.files['state.py'], /score = 5/);
  console.log('R9 skills, examples, spriteKit, visualQa, and r9Agent tests passed');
} finally {
  globalThis.fetch = origFetch;
}

// R9.2 tests: flexible DSL/palette alias, state-reachability QA, and rollback_best snapshot recovery
const flexSpr = api.buildSprite({
  name: 'alien',
  mode: 'dsl',
  palette: 'moon',
  width: 10,
  height: 10,
  ops: [{ type: 'circle', cx: 5, cy: 5, r: 3, color: 'B' }],
});
assert.ok(flexSpr.rows.some((r) => r.includes('O')) && flexSpr.palette.O === 0x0f172a);
assert.equal(api.evaluateVisualQa({ width: 480, height: 320, data: richData }, { ...api.seed, 'state.py': "scene = 'title'\ndef update(e):\n    pass" }).passed, false);

let rbTurn = 0;
const rbMocks = [
  { tool_calls: [{ id: 'b1', function: { name: 'edit_file', arguments: JSON.stringify({ file: 'state.py', before: 'score = 0', after: 'score = 77' }) } }] },
  { tool_calls: [{ id: 'b2', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9.2 快照', summary: '測試' }) } }] },
  { tool_calls: [{ id: 'b3', function: { name: 'look_at_screen', arguments: '{}' } }] },
  { tool_calls: [{ id: 'b4', function: { name: 'edit_file', arguments: JSON.stringify({ file: 'state.py', before: 'score = 77', after: 'score = 999' }) } }] },
  { tool_calls: [{ id: 'b5', function: { name: 'rollback_best', arguments: '{}' } }] },
  { tool_calls: [{ id: 'b6', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.2 快照', category: 'game', summary: '測試' }) } }] },
];
globalThis.fetch = async () => {
  const choiceMsg = rbMocks[rbTurn++] ?? rbMocks[rbMocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const rbOut = await api.runR9CodingAgent({
    config: { provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite', rememberKey: false },
    apiKey: 'sk-r92-test',
    prompt: '測試 R9.2 回退',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.match(rbOut.payload.files['state.py'], /score = 77/);
  console.log('R9.2 flexible DSL, state reachability QA, and rollback_best passed');
} finally {
  globalThis.fetch = origFetch;
}

// R9.3 tests: 1,472-asset catalog search & rasterization + DSL out-of-bounds auto-scale
const scaledSpr = api.buildSprite({
  name: 'bigcat',
  mode: 'dsl',
  palette: 'ocean',
  width: 24,
  height: 24,
  ops: [{ op: 'circle', cx: 36, cy: 36, r: 4, color: 'A' }],
});
assert.ok(scaledSpr.rows.some((r) => r.includes('A') || r.includes('H') || r.includes('S')));

const catJson = JSON.parse(readFileSync('public/assets/catalog.v1.json', 'utf8'));
api.setAssetCatalogForTest(catJson);
const catHits = await api.searchAssets('貓', 5);
assert.equal(catHits.length, 5);
const meteorHits = await api.searchAssets('隕石', 5);
assert.ok(meteorHits.some((h) => h.id.includes('meteor')));
const renderedAsset = await api.renderAssetToSprite(catHits[0].id, 16);
assert.equal(renderedAsset.width, 16);
assert.match(renderedAsset.pythonSnippet, /screen\.sprite_map/);
api.setAssetCatalogForTest(null);
console.log('R9.3 assetCatalog (1472 items) search, sprite render, and DSL auto-scale passed');

// R9.4 tests: pre-flight Python linter & Desktop AI Coding Parity scorer
const lintBad = api.lintWorkspace({
  ...api.seed,
  'state.py': "score = 0\ndef update(e):\n    score += 1",
  'ui.py': "import os\ndef draw():\n    while True:\n        safe_text(10, 236, 'cut', 0xffff, 1)",
});
assert.ok(lintBad.some((l) => l.file === 'state.py' && l.message.includes('global')));
assert.ok(lintBad.some((l) => l.file === 'ui.py' && l.message.includes('import')));
assert.ok(lintBad.some((l) => l.file === 'ui.py' && l.message.includes('while')));
assert.ok(lintBad.some((l) => l.file === 'ui.py' && l.level === 'warning' && l.message.includes('236')));

const parity = api.computeDesktopParityScore({
  passed: true,
  apiTurns: 9,
  editSuccess: 4,
  editTotal: 4,
  usedAssetCatalog: true,
  visualQaScore: 100,
  totalTokens: 78000,
  durationMs: 28000,
  hasLint: true,
  hasRollback: true,
  hasDiffUi: true,
});
assert.equal(parity.totalPercent, 100);

// R9.7 test: run_verify auto-computes visual QA so finish_task succeeds without look_at_screen
let r97Turn = 0;
const r97Mocks = [
  { tool_calls: [{ id: 'v1', function: { name: 'edit_file', arguments: JSON.stringify({ file: 'state.py', before: 'score = 0', after: 'score = 88' }) } }] },
  { tool_calls: [{ id: 'v2', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9.7 直出', summary: '測試' }) } }] },
  { tool_calls: [{ id: 'v3', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.7 直出', category: 'game', summary: '測試' }) } }] },
];
globalThis.fetch = async (url) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  const choiceMsg = r97Mocks[r97Turn++] ?? r97Mocks[r97Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r97Out = await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r97-test',
    prompt: '測試 R9.7 自動 QA',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.ok(r97Out.qa?.passed);
  assert.equal(r97Out.parity?.dimensions.find((d) => d.key === 'convergence')?.note, '3 輪');
  console.log('R9.7 auto-QA inside run_verify passed');
} finally {
  globalThis.fetch = origFetch;
}

// R9.8 test: pre-flight asset discovery + batch use_assets tool
api.setAssetCatalogForTest(catJson);
let r98SeenPresearch = false;
let r98Turn = 0;
const r98Mocks = [
  { tool_calls: [{ id: 'u1', function: { name: 'use_assets', arguments: JSON.stringify({ items: [{ id: catHits[0].id, size: 16 }, { id: meteorHits[0].id, size: 16 }] }) } }] },
  { tool_calls: [{ id: 'u2', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9.8 批次素材', summary: '測試' }) } }] },
  { tool_calls: [{ id: 'u3', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.8 批次素材', category: 'game', summary: '測試' }) } }] },
];
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body || '{}'));
  const userText = JSON.stringify(body.messages || []);
  if (userText.includes('預先檢索圖庫候選素材') && userText.includes('預設工作區契約')) r98SeenPresearch = true;
  const choiceMsg = r98Mocks[r98Turn++] ?? r98Mocks[r98Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r98Out = await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r98-test',
    prompt: '太空貓咪閃避隕石',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.ok(r98SeenPresearch);
  assert.ok(r98Out.steps.some((s) => s.tool === 'use_assets' && s.status === 'ok'));
  console.log('R9.8 pre-flight asset discovery and use_assets passed');
} finally {
  globalThis.fetch = origFetch;
  api.setAssetCatalogForTest(null);
}

// R9.9 test: ToolLoopGuardrail blocks duplicate and 4th consecutive batch_write
const g99 = new api.ToolLoopGuardrail();
assert.equal(g99.checkBefore('batch_write', '{"a":1}').action, 'allow');
g99.recordResult('batch_write', '{"a":1}', true);
assert.equal(g99.checkBefore('batch_write', '{"a":1}').action, 'block');
g99.recordResult('batch_write', '{"a":2}', true);
g99.recordResult('batch_write', '{"a":3}', true);
assert.equal(g99.checkBefore('batch_write', '{"a":4}').action, 'block');
console.log('R9.9 ToolLoopGuardrail repetitive-success protection passed');

// R9.11 test: applySmartEdit diagnostic window & batch_edit
const longPy = Array.from({ length: 20 }, (_, i) => `line_${i} = ${i}`).join('\n') + '\ndef draw_cat():\n    screen.text(10, 10, "hi", 0xffff, 1)\n';
const smartFail = api.applySmartEdit(longPy, 'def draw_cat():\n    screen.text(99, 99, "miss", 0xffff, 1)', 'pass');
assert.equal(smartFail.ok, false);
assert.match(smartFail.error, /draw_cat/);

let r911Turn = 0;
const r911Mocks = [
  {
    tool_calls: [
      {
        id: 'be1',
        function: {
          name: 'batch_edit',
          arguments: JSON.stringify({
            edits: [
              { file: 'state.py', before: 'score = 0', after: 'score = 42' },
              { file: 'ui.py', before: "label(8, 8, scene)", after: "label(8, 8, 'R9.11')" },
            ],
          }),
        },
      },
    ],
  },
  { tool_calls: [{ id: 'be2', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9.11 批次修補', summary: '測試' }) } }] },
  { tool_calls: [{ id: 'be3', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.11 批次修補', category: 'game', summary: '測試' }) } }] },
];
globalThis.fetch = async (url) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  const choiceMsg = r911Mocks[r911Turn++] ?? r911Mocks[r911Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r911Out = await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r911-test',
    prompt: '測試 batch_edit',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.match(r911Out.payload.files['state.py'], /score = 42/);
  assert.match(r911Out.payload.files['ui.py'], /R9\.11/);
  console.log('R9.11 batch_edit and diagnostic smart-edit passed');
} finally {
  globalThis.fetch = origFetch;
}

// R9.12 test: deeper pythonLint (screen.fill, time.sleep, missing draw_*, missing entry points)
const lintDeep = api.lintWorkspace({
  ...api.seed,
  'state.py': 'x = 1',
  'ui.py': 'def not_draw():\n    screen.fill(0)\n    time.sleep(1)\n    draw_ghost_cat(10, 10, 2)',
});
assert.ok(lintDeep.some((l) => l.file === 'state.py' && l.message.includes('update')));
assert.ok(lintDeep.some((l) => l.file === 'ui.py' && l.message.includes('screen.fill')));
assert.ok(lintDeep.some((l) => l.file === 'ui.py' && l.message.includes('time.sleep')));
assert.ok(lintDeep.some((l) => l.file === 'ui.py' && l.message.includes('draw_ghost_cat')));
assert.ok(lintDeep.some((l) => l.file === 'ui.py' && l.message.includes('def draw')));
console.log('R9.12 deeper pythonLint checks passed');

// R9.13 test: compactMessages v2 prunes old read_file / FAIL logs (>2 turns) and post-write assets (>3 turns)
const v2Msgs = [
  { role: 'tool', tool_call_id: 'a1', content: 'draw_cat():\n' + 'x'.repeat(220), _toolName: 'use_assets', _turn: 1 },
  { role: 'tool', tool_call_id: 'a2', content: 'FAIL：NameError\n' + 'y'.repeat(220), _toolName: 'run_verify', _turn: 2 },
  { role: 'tool', tool_call_id: 'a3', content: '已批次寫入 state.py, ui.py。', _toolName: 'batch_write', _turn: 3 },
];
const v2Out = api.compactMessages(v2Msgs, 6);
assert.match(v2Out[0].content, /已壓縮.*draw_cat/);
assert.match(v2Out[1].content, /已壓縮.*run_verify/);
console.log('R9.13 smart compaction v2 passed');

// R9.14 test: batch_write(verify=true) converges in 2 turns directly to finish_task
let r914Turn = 0;
const r914Mocks = [
  {
    tool_calls: [
      {
        id: 'bwv1',
        function: {
          name: 'batch_write',
          arguments: JSON.stringify({
            files: {
              'state.py': "scene='title'\ndef update(e):\n    global scene\n    if e=='ok':\n        scene='play'\n    elif e=='back':\n        scene='title'",
              'ui.py': "def draw():\n    screen.clear(0)\n    label(10,10,scene)\n    screen.flush()",
            },
            verify: true,
            title: 'R9.14 兩輪直出',
            summary: '測試',
          }),
        },
      },
    ],
  },
  {
    tool_calls: [
      {
        id: 'bwv2',
        function: {
          name: 'finish_task',
          arguments: JSON.stringify({ title: 'R9.14 兩輪直出', category: 'game', summary: '測試' }),
        },
      },
    ],
  },
];
globalThis.fetch = async (url) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  const choiceMsg = r914Mocks[r914Turn++] ?? r914Mocks[r914Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r914Out = await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r914-test',
    prompt: '測試 batch_write verify',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.equal(r914Out.parity?.dimensions.find((d) => d.key === 'convergence')?.note, '2 輪');
  assert.ok(r914Out.qa?.passed);
  console.log('R9.14 batch_write verify=true 2-turn convergence passed');

// R9.17 test: resilient argument shapes for use_assets (ids/fuzzy fallback) & batch_write (array/top-level)
api.setAssetCatalogForTest(catJson);
let r917Turn = 0;
const r917Mocks = [
  { tool_calls: [{ id: 'f1', function: { name: 'use_assets', arguments: JSON.stringify({ ids: ['cat_nonexistent_fuzzy', meteorHits[0].id], size: 16 }) } }] },
  {
    tool_calls: [
      {
        id: 'f2',
        function: {
          name: 'batch_write',
          arguments: JSON.stringify({
            files: [
              { file: 'state.py', content: "scene='title'\ndef update(e):\n    global scene\n    if e=='ok':\n        scene='play'\n    elif e=='back':\n        scene='title'" },
              { path: 'ui.py', content: "def draw():\n    screen.clear(0)\n    label(10,10,scene)\n    screen.flush()" },
            ],
            verify: true,
            title: 'R9.17 彈性參數',
            summary: '測試',
          }),
        },
      },
    ],
  },
  { tool_calls: [{ id: 'f3', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.17 彈性參數', category: 'game', summary: '測試' }) } }] },
];
globalThis.fetch = async (url) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  const choiceMsg = r917Mocks[r917Turn++] ?? r917Mocks[r917Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r917Out = await api.runR9CodingAgent({
    config: { provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', rememberKey: false },
    apiKey: 'sk-r917-test',
    prompt: '測試彈性參數',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.ok(r917Out.steps.some((s) => s.tool === 'use_assets' && s.status === 'ok'));
  assert.ok(r917Out.qa?.passed);
  console.log('R9.17 resilient use_assets and batch_write parsing passed');
} finally {
  globalThis.fetch = origFetch;
  api.setAssetCatalogForTest(null);
}

// R9.18 test: multi-entity pre-search includes BOTH cat and meteor for "太空貓咪閃避隕石"
api.setAssetCatalogForTest(catJson);
let r918PromptDump = '';
let r918Turn = 0;
const r918Mocks = [
  { tool_calls: [{ id: 'm1', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9.18 多實體', summary: '測試' }) } }] },
  { tool_calls: [{ id: 'm2', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.18 多實體', category: 'game', summary: '測試' }) } }] },
];
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  if (r918Turn === 0) r918PromptDump = String(init?.body || '');
  const choiceMsg = r918Mocks[r918Turn++] ?? r918Mocks[r918Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r918-test',
    prompt: '製作一款太空貓咪閃避隕石遊戲',
    category: 'game',
    verifyWorkspace: async (files) => {
      const p = await api.packRoute1BMergedBin(base, api.link(files), {});
      return { ok: true, report: 'PASS', packed: p, preview: { width: 480, height: 320, data: richData } };
    },
  });
  assert.match(r918PromptDump, /cat_/);
  assert.match(r918PromptDump, /meteor/);
  console.log('R9.18 multi-entity balanced pre-search passed');
} finally {
  globalThis.fetch = origFetch;
  api.setAssetCatalogForTest(null);
}

// R9.19 test: zero false-positive global lint on params/for-vars + horizontal text overlap warning
const lint919 = api.lintWorkspace({
  ...api.seed,
  'state.py': "i = 0\nscore = 0\ndef helper(score):\n    score = 1\n    for i in range(3):\n        pass\ndef update(e):\n    pass",
  'ui.py': "def draw():\n    screen.clear(0)\n    label(10, 260, '確認敲木魚')\n    label(40, 262, '上/下切換')\n    screen.flush()",
});
assert.equal(lint919.some((l) => l.file === 'state.py' && l.message.includes('global')), false);
assert.ok(lint919.some((l) => l.file === 'ui.py' && l.level === 'warning' && l.message.includes('水平重疊')));
console.log('R9.19 zero-false-positive lint and text-overlap detection passed');

// R9.20 test: indentation-tolerant applySmartEdit succeeds on unique match & rejects ambiguous match
const indSrc = 'def draw():\n    if scene == "play":\n        score_x = 10\n        label(score_x, 10, "hi")\n';
const indOk = api.applySmartEdit(indSrc, 'score_x = 10\nlabel(score_x, 10, "hi")', 'score_x = 20\nlabel(score_x, 10, "ok")');
assert.equal(indOk.ok, true);
assert.equal(indOk.repaired, true);
assert.match(indOk.content, /        score_x = 20\n        label\(score_x, 10, "ok"\)/);
const indDup = api.applySmartEdit('    x = 1\n        x = 1\n', 'x = 1', 'x = 2');
assert.equal(indDup.ok, false);
console.log('R9.20 indentation-tolerant applySmartEdit passed');

// R9.21 test: audio & NVS guidance warnings
const lint921 = api.lintWorkspace(
  {
    ...api.seed,
    'state.py': "def update(e):\n    pass",
    'ui.py': "def draw():\n    screen.clear(0)\n    screen.flush()",
  },
  '顯示最高分並存NVS',
);
assert.ok(lint921.some((l) => l.level === 'warning' && l.message.includes('nvs.set')));
assert.ok(lint921.some((l) => l.level === 'warning' && l.message.includes('audio.play_tone')));
console.log('R9.21 audio and NVS guidance passed');

// R9.23 test: visualQa supports tool/timer states and reports hudVisible/hasSprites
const toolQa = api.evaluateVisualQa(
  { width: 480, height: 320, data: richData },
  {
    ...api.seed,
    'state.py': "scene = 'work'\ndef update(e):\n    global scene\n    if e == 'ok': scene = 'pause'\n    elif e == 'up': scene = 'break'",
    'ui.py': "def draw():\n    screen.clear(0)\n    screen.sprite_map(0, 0, 2, 2, 'AA', {'A': 0xffff})\n    screen.flush()",
  },
);
assert.equal(toolQa.passed, true);
assert.equal(toolQa.hasSprites, true);
assert.match(toolQa.summary, /HUD=/);
console.log('R9.23 visualQa tool states, HUD clarity, and sprite check passed');

// R9.27 test: system prompt is 100% static across different prompts, maxSteps, and initialFiles
const sysMsgs = [];
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  const body = JSON.parse(String(init?.body || '{}'));
  sysMsgs.push(body.messages?.[0]?.content ?? '');
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            tool_calls:
              sysMsgs.length % 2 === 1
                ? [{ id: 's1', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'T', summary: 'S' }) } }]
                : [{ id: 's2', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'T', category: 'game', summary: 'S' }) } }],
          },
        },
      ],
      usage: { prompt_tokens: 5, completion_tokens: 5 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
};
try {
  await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r927-a',
    prompt: '測試 A',
    category: 'game',
    maxSteps: 12,
    verifyWorkspace: async (files) => ({ ok: true, report: 'PASS', packed: await api.packRoute1BMergedBin(base, api.link(files), {}), preview: { width: 480, height: 320, data: richData } }),
  });
  await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r927-b',
    prompt: '測試 B',
    category: 'tool',
    maxSteps: 25,
    initialFiles: { ...api.seed },
    verifyWorkspace: async (files) => ({ ok: true, report: 'PASS', packed: await api.packRoute1BMergedBin(base, api.link(files), {}), preview: { width: 480, height: 320, data: richData } }),
  });
  assert.equal(sysMsgs[0], sysMsgs[2]);
  console.log('R9.27 static-prefix system prompt passed');

// R9.28 test: buildWorkspaceOutline extracts vars/funcs and injects into follow-up initialFiles runs
const outline = api.buildWorkspaceOutline(api.seed);
assert.match(outline, /state\.py.*L5: def update\(event\)/);
assert.match(outline, /ui\.py.*L1: def draw\(\)/);
let r928Body = '';
let r928Turn = 0;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  if (r928Turn === 0) r928Body = String(init?.body || '');
  const tc =
    r928Turn++ === 0
      ? [{ id: 'o1', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'O', summary: 'S' }) } }]
      : [{ id: 'o2', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'O', category: 'game', summary: 'S' }) } }];
  return new Response(JSON.stringify({ choices: [{ message: { tool_calls: tc } }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r928',
    prompt: '微調測試',
    category: 'game',
    initialFiles: { ...api.seed },
    verifyWorkspace: async (files) => ({ ok: true, report: 'PASS', packed: await api.packRoute1BMergedBin(base, api.link(files), {}), preview: { width: 480, height: 320, data: richData } }),
  });
  assert.match(r928Body, /現有工作區符號大綱/);
  assert.match(r928Body, /L5: def update\(event\)/);
  console.log('R9.28 buildWorkspaceOutline follow-up injection passed');

// R9.29 test: deterministic autoRepairTrivialTypos fixes screen.fill & time.sleep
const rep929 = api.autoRepairTrivialTypos('def draw():\n    screen.fill(0x0000)\n    time.sleep(0.05)\n');
assert.match(rep929.code, /screen\.clear\(0x0000\)/);
assert.match(rep929.code, /time\.sleep_ms\(50\)/);
assert.equal(rep929.fixes.length, 2);
console.log('R9.29 deterministic autoRepairTrivialTypos passed');

// R9.30 test: transient 503 auto-retried with backoff and succeeds on 200
let r930Attempt = 0;
globalThis.fetch = async (url) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  r930Attempt++;
  if (r930Attempt === 1) return new Response('Service Unavailable', { status: 503 });
  const tc =
    r930Attempt === 2
      ? [{ id: 'r1', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9.30', summary: 'Retry' }) } }]
      : [{ id: 'r2', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.30', category: 'game', summary: 'Retry' }) } }];
  return new Response(JSON.stringify({ choices: [{ message: { tool_calls: tc } }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r930Out = await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r930',
    prompt: '測試 503 自動重試',
    category: 'game',
    verifyWorkspace: async (files) => ({ ok: true, report: 'PASS', packed: await api.packRoute1BMergedBin(base, api.link(files), {}), preview: { width: 480, height: 320, data: richData } }),
  });
  assert.equal(r930Attempt, 3);
  assert.ok(r930Out.qa?.passed);
  console.log('R9.30 transient 429/5xx exponential-backoff retry passed');
} finally {
  globalThis.fetch = origFetch;
}

// R9.37 test: 3rd batch_write is blocked & redirected to batch_edit
let r937Turn = 0;
const r937Mocks = [
  { tool_calls: [{ id: 'bw1', function: { name: 'batch_write', arguments: JSON.stringify({ files: { 'state.py': "scene='title'\ndef update(e):\n    global scene\n    if e=='ok': scene='play'\n    elif e=='up': scene='play'" } }) } }] },
  { tool_calls: [{ id: 'bw2', function: { name: 'batch_write', arguments: JSON.stringify({ files: { 'ui.py': "def draw():\n    screen.clear(0)\n    screen.flush()" } }) } }] },
  { tool_calls: [{ id: 'bw3', function: { name: 'batch_write', arguments: JSON.stringify({ files: { 'ui.py': "def draw():\n    screen.clear(1)\n    screen.flush()" } }) } }] },
  { tool_calls: [{ id: 'bw4', function: { name: 'run_verify', arguments: JSON.stringify({ title: 'R9.37', summary: 'Guard' }) } }] },
  { tool_calls: [{ id: 'bw5', function: { name: 'finish_task', arguments: JSON.stringify({ title: 'R9.37', category: 'game', summary: 'Guard' }) } }] },
];
globalThis.fetch = async (url) => {
  if (!String(url).includes('chat/completions')) return new Response('not found', { status: 404 });
  const choiceMsg = r937Mocks[r937Turn++] ?? r937Mocks[r937Mocks.length - 1];
  return new Response(JSON.stringify({ choices: [{ message: choiceMsg }], usage: { prompt_tokens: 5, completion_tokens: 5 } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
try {
  const r937Out = await api.runR9CodingAgent({
    config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', rememberKey: false },
    apiKey: 'sk-r937',
    prompt: '測試 batch_write 上限護欄',
    category: 'game',
    verifyWorkspace: async (files) => ({ ok: true, report: 'PASS', packed: await api.packRoute1BMergedBin(base, api.link(files), {}), preview: { width: 480, height: 320, data: richData } }),
  });
  assert.ok(r937Out.steps.some((s) => s.tool === 'batch_write' && s.status === 'error' && s.summary.includes('攔截整檔重寫')));
  console.log('R9.37 batch_write-to-batch_edit guard passed');
} finally {
  globalThis.fetch = origFetch;
}
} finally {
  globalThis.fetch = origFetch;
}
} finally {
  globalThis.fetch = origFetch;
}
} finally {
  globalThis.fetch = origFetch;
}
assert.equal(parity.grade, 'S');

const compacted = api.compactMessages(
  [{ role: 'tool', tool_call_id: 't1', content: 'def draw_cat_sit(x,y):\n' + 'x'.repeat(240), _toolName: 'use_asset', _turn: 1 }],
  11,
);
assert.match(compacted[0].content, /draw_cat_sit/);
assert.ok(compacted[0].content.length < 100);
console.log('R9.4/R9.6 pythonLint, Desktop Parity Scorer, and 8-turn compaction passed');

// R9.38：精靈尺寸限制與截斷 JSON 修復提示
assert.equal(api.clampSpriteSize(24), 18);
assert.equal(api.clampSpriteSize(8), 12);
assert.equal(api.clampSpriteSize(undefined), 16);
assert.equal(api.clampSpriteSize(15.6), 16);
const batchTruncHint = api.buildJsonParseErrorHint(
  'batch_write',
  '{"files":{"ui.py":"print(1',
  new SyntaxError('Unterminated string in JSON'),
  2,
);
assert.match(batchTruncHint, /write_file 逐檔寫入/);
assert.match(batchTruncHint, /連續發生 2 次/);
const writeTruncHint = api.buildJsonParseErrorHint(
  'write_file',
  '{"path":"ui.py","content":"x',
  new SyntaxError('Unexpected end of JSON input'),
  1,
);
assert.match(writeTruncHint, /縮短單次寫入內容/);
console.log('R9.38 sprite size clamp and JSON truncation hint passed');
