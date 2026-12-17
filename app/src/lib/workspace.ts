import { galleryCode } from './gallery';
import {artFor} from './studio';
export const seed = {
  'state.py': `scene = 'title'
score = 0
level = 1
cursor = 0
def update(event):
    global scene, cursor
    if event == 'back':
        scene = 'title'
    elif event == 'ok':
        scene = 'play'
    elif event == 'up' or event == 'down':
        cursor = 1 - cursor`,
  'ui.py': `def draw():
    screen.clear(0x102540)
    label(8, 8, scene)
    menu(['開始', '設定'], cursor, 60)
    screen.flush()`,
  'input_handler.py': `last_event_ms = -100
def read_event():
    global last_event_ms
    event = poll_key()
    now = time.ticks_ms()
    if event and time.ticks_diff(now, last_event_ms) >= 70:
        last_event_ms = now
        return event
    return ''
def poll_key():
    if keys.long_pressed(keys.CONFIRM):
        return 'back'
    if keys.pressed(keys.CONFIRM):
        return 'ok'
    if keys.pressed(keys.UP):
        return 'up'
    if keys.pressed(keys.DOWN):
        return 'down'
    return ''`,
  'main.py': `def main():
    while True:
        update(read_event())
        draw()
        time.sleep_ms(40)
main()`,
};
export type Sources = typeof seed;
const legacyTextPlacement = `    for box in _text_boxes:
        if x < box[2] and x+w > box[0] and y < box[3] and y+h > box[1]:
            y = box[1]-h-8 if box[3]+h+4 > 304 else box[3]+4
    if len(_text_boxes) >= 32:
        _text_boxes.clear()
    _text_boxes.append((x,y,x+w,y+h))
`;
const textPlacement = `    if (x,y,x+w,y+h,text,color) in _text_boxes:
        return
    origin = y
    for _attempt in range(len(_text_boxes)+1):
        moved = False
        for box in _text_boxes:
            if x < box[2] and x+w > box[0] and y < box[3] and y+h > box[1]:
                y = box[3]+4
                moved = True
        if not moved:
            break
    if y+h > 320 and y != origin:
        y = origin
        for _attempt in range(len(_text_boxes)+1):
            moved = False
            for box in _text_boxes:
                if x < box[2] and x+w > box[0] and y < box[3] and y+h > box[1]:
                    y = box[1]-h-4
                    moved = True
            if not moved:
                break
    if y < 0:
        y = origin
    if len(_text_boxes) < 64:
        _text_boxes.append((x,y,x+w,y+h,text,color))
`;
const legacyBase = `import time
from passport_sdk import screen, keys, nvs, audio
_text_boxes = []
def safe_text(x, y, value, color, scale=1):
    text = str(value)
    w = 0
    for ch in text:
        w += 8 if ord(ch) < 128 else 16
    scale = max(1, int(scale))
    if w*scale > 224 or (scale > 1 and x+w*scale > 236):
        scale = 1
        x = (240-w)//2
    w *= scale
    h = 16*scale
    margin = 16 if y < 24 or y > 274 else 6
    x = max(margin, min(int(x), 240-margin-w)) if w <= 240-margin*2 else max(0,(240-w)//2)
    y = max(0, min(int(y), 320-h))
${legacyTextPlacement}    screen.text(x,y,text,color,scale)
def present():
    screen.flush()
    _text_boxes.clear()
def sparkle(x,y,t):
    r = 2 + (t//200)%3
    screen.line(x-r,y,x+r,y,0xffdc60)
    screen.line(x,y-r,x,y+r,0xffdc60)
    screen.pixel(x,y,0xffffff)
def meter(x,y,w,value,limit):
    screen.fill_round_rect(x,y,w,8,4,0x203858)
    n = min(w,max(0,w*value//max(1,limit)))
    if n > 0:
        screen.fill_round_rect(x,y,n,8,min(4,n//2),0x44eec2)
def label(x, y, value, fg=0xffff):
    x = max(0, min(224, int(x)))
    y = max(0, min(304, int(y)))
    safe_text(x, y, value, fg, 1)
def menu(items, index, top):
    for i in range(min(len(items), 9)):
        y = top + 28*i
        if y >= 0 and y <= 296:
            screen.fill_rect(4, y, 232, 24, 0xffd060 if i == index else 0x102540)
            label(10, y+4, items[i], 0 if i == index else 0xffff)`;
export const base = legacyBase.replace(legacyTextPlacement, textPlacement);

export function patch(prev: Sources | undefined, changes: Partial<Sources>) {
  const next = { ...(prev ?? seed) };
  const names = Object.keys(changes) as (keyof Sources)[];
  if (
    !names.length ||
    (prev &&
      names.length === 4 &&
      [0, 4].includes(names.filter((name) => changes[name] !== prev[name]).length))
  )
    throw Error('改版須局部修改 1 到 3 個檔案');
  for (const name of names) {
    const body = changes[name];
    if (!Object.hasOwn(seed, name) || typeof body !== 'string' || !body.trim())
      throw Error('模組錯誤 ' + name);
    next[name] = body;
  }
  if (!prev && (!names.includes('state.py') || !names.includes('ui.py')))
    throw Error('新作品需要 state.py 和 ui.py');
  return next;
}
// Restrict rewrites to standalone calls and redundant top-level SDK imports.
export function normalizeModules(input: Partial<Sources>) {
  const delta: Partial<Sources> = {};
  for (const name of Object.keys(input) as (keyof Sources)[]) {
    const body = input[name];
    if (!Object.hasOwn(seed, name) || typeof body !== 'string') throw Error('模組錯誤 ' + name);
    if (body.includes('"""') || body.includes("'''")) {
      delta[name] = body;
      continue;
    }
    delta[name] = body
      // R5 MicroPython has no long integers. Keep this common game RNG within small-int range.
      .replace(/^([ \t]*)seed = \(seed \* 1103515245 \+ 12345\) & 0x7fffffff[ \t]*\r?$/gm, '$1seed = ((seed % 65536) * 109 + 1021) % 65536')
      .replace(/\r\n/g, '\n')
      .replace(
        /^(?:import[ \t]+time|from[ \t]+passport_sdk[ \t]+import[ \t]+(?:keys|screen|audio|nvs)(?:[ \t]*,[ \t]*(?:keys|screen|audio|nvs))*)[ \t]*(?:#[^\n]*)?(?:\n|$)/gm,
        '',
      )
      .replace(/^([ \t]*)screen\.text\(/gm, '$1safe_text(')
      .replace(/^([ \t]*)screen\.flush\(\)[ \t]*(?=#|$)/gm, '$1present()');
  }
  return delta;
}
export function homeShortcut(files: Sources, request: string) {
  let state = files['state.py'],
    main = files['main.py'];
  // Only adapt the known event-loop convention, never custom input semantics.
  if (
    /^def main\(\):$/m.test(main) &&
    /長按確認(?:鍵)?[ ]*(?:回|返回)(?:首頁|主畫面)/.test(request) &&
    /^scene\s*=\s*['"]title['"]/m.test(state) &&
    /^def update\(event\):/m.test(state) &&
    /^        update\(read_event\(\)\)$/m.test(main) &&
    !/^    global .*scene/m.test(main)
  ) {
    main = main
      .replace(/^def main\(\):$/m, 'def main():\n    global scene')
      .replace(
        /^        update\(read_event\(\)\)$/m,
        "        _action = read_event()\n        if _action == 'back':\n            scene = 'title'\n        else:\n            update(_action)",
      );
  }
  if (/^anim_t = 0$/m.test(state) && !/^ +anim_t =/m.test(state) && !/^ +global .*anim_t/m.test(main)) {
    main = main
      .replace(/^def main\(\):$/m, 'def main():\n    global anim_t')
      .replace(
        /^        (?:anim_t = time\.ticks_ms\(\)\n        )?draw\(\)$/m,
        '        anim_t = time.ticks_ms()\n        draw()',
      );
  }
  return main === files['main.py'] ? files : { ...files, 'main.py': main };
}

// Handle conventional high-score games only. Persist on an improved result,
// not on each frame or on the initial zero-score screen.
export function scoreGuard(files: Sources) {
  let state = files['state.py'];
  if (
    !/^best_score = load_best\(\)$/m.test(state) ||
    !/^NVS_NS = ['"]/m.test(state) ||
    !/^score = 0$/m.test(state) ||
    !files['ui.py'].includes('最高分') ||
    !/^ +scene = ['"]result['"]$/m.test(state) ||
    !/^def update\(event\):\n    global .*score/m.test(state)
  )
    return files;
  state = state.replace(
    /^best_score = load_best\(\)$/m,
    "best_score = load_best()\ntry:\n    _saved_best = nvs.get(NVS_NS, 'r4_best')\n    if _saved_best:\n        _value = int(_saved_best)\n        if nvs.get(NVS_NS, 'r4_check') == str((_value * 7 + 17) % 997):\n            best_score = max(best_score, _value)\nexcept Exception:\n    pass\n_persisted_best = best_score",
  );
  const start = state.indexOf('def update(event):');
  const end = state.indexOf('\ndef ', start + 1);
  let body = state.slice(start, end < 0 ? undefined : end);
  if (!/^ +scene = ['"]result['"]$/m.test(body)) return files;
  body = body
    .replace(
      /^    global (.*)$/m,
      (_, names: string) =>
        '    global ' + [...new Set([...names.split(/,\s*/), 'best_score', '_persisted_best'])].join(', '),
    )
    .replace(
      /^( +)scene = ['"]result['"]$/gm,
      (line, indent) =>
        line +
        '\n' +
        [
          'best_score = max(best_score, score)',
          'if best_score > _persisted_best:',
          "    nvs.set(NVS_NS, 'r4_best', str(best_score))",
          "    nvs.set(NVS_NS, 'r4_check', str((best_score * 7 + 17) % 997))",
          '    _persisted_best = best_score',
        ]
          .map((t) => indent + t)
          .join('\n'),
    );
  return { ...files, 'state.py': state.slice(0, start) + body + (end < 0 ? '' : state.slice(end)) };
}
export function link(files: Sources, legacyLayout = false) {
  return [
    legacyLayout ? legacyBase : base,
    galleryCode(Object.values(files).join('\n')),
    ...artFor(Object.values(files).join('\n')),
    ...(Object.keys(seed) as (keyof Sources)[]).map((name) => '# ' + name + '\n' + files[name]),
  ].join('\n\n');
}

export type Edit = { file: keyof Sources; before: string; after: string };
export function editSources(prev: Sources | undefined, edits: Edit[]) {
  if (!prev || !Array.isArray(edits) || !edits.length || edits.length > 24)
    throw Error('局部編輯缺少基準或超過 24 處');
  const delta: Partial<Sources> = {};
  for (const { file, before, after } of edits) {
    if (
      !Object.hasOwn(seed, file) ||
      typeof before !== 'string' ||
      !before.trim() ||
      typeof after !== 'string'
    )
      throw Error('片段格式錯誤');
    const source = delta[file] ?? prev[file];
    const i = source.indexOf(before);
    if (i < 0 || source.lastIndexOf(before) !== i) throw Error(file + ' 找不到唯一片段，請補上前後文');
    delta[file] = source.slice(0, i) + after + source.slice(i + before.length);
  }
  return patch(prev, delta);
}
