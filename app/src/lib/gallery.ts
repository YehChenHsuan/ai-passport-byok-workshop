import gallery from './passportGallery.json';

export function galleryCode(source: string) {
  const ids = Array.from(source.matchAll(/\bgallery_art\(\s*['"]([a-z][a-z0-9_]{0,27})['"]/g), match => match[1]);
  const entries = [...gallery, ...embeddedArt(source)].filter(([id]) => ids.includes(id as string));
  if (entries.length > 2) throw Error('每件作品最多使用兩張圖庫素材');
  if (ids.some(id => !entries.some(entry => entry[0] === id))) throw Error('未知的掌機圖庫素材');
  if (!entries.length) return '';
  return [
    '_gallery = {' + entries.map(([id, , palette, pixels]) => JSON.stringify(id) + ': (' + JSON.stringify(pixels) + ', ' + JSON.stringify(palette) + ')').join(', ') + '}',
    'def gallery_art(name, x, y):',
    '    rows, palette = _gallery[name]',
    '    screen.sprite_map(x, y, rows, palette, 3)',
  ].join('\n');
}

export function galleryBrief() {
  const custom = localArt().map(([id, title]) => id + ' ' + title).join('、');
  return (custom ? '本機自訂素材可直接指定 ID：' + custom + '。' : '') + 'R6 已內建 ImageGen 插畫。邀請使用 gallery_art("素材ID",54,64) 畫在主舞台，尺寸132×144，先畫背景再畫圖，狀態與按鍵提示用程式繪製並保留間距。僅用文字常數 ID，每作最多兩張，不必自行定義或回傳素材。素材：' + gallery.map(([id, title]) => id + ' ' + title).join('、');
}

export function suggestedGalleryArt(request: string): string | undefined {
  const prompt = request.split('以下為測試診斷')[0];
  if (/(?:不要|不用|禁用|不使用|無需).{0,6}(?:圖片|插圖|圖庫|素材)|純文字/.test(prompt)) return;
  const custom = prompt.match(/\blocal_[a-z0-9_]{1,20}\b/)?.[0];
  if (custom && localArt().some(([id]) => id === custom)) return custom;
  if (/水豚|卡皮巴拉/.test(prompt)) return 'clay';
  if (/寵物|萌寵|森林動物|森林夥伴|小獸/.test(prompt)) return 'forest';
  if (/鐵道|火車|電車/.test(prompt)) return 'rail';
  if (/潛水艇|海底探險/.test(prompt)) return 'reef';
}
export function hasGalleryArt(source: string, expected?: string) {
  return source.split('\n').filter(line => !line.trimStart().startsWith('#')).some(line =>
    [...line.matchAll(/\bgallery_art\(\s*['"]([a-z][a-z0-9_]{0,27})['"]/g)]
      .some(match => !expected || match[1] === expected),
  );
}

type GalleryEntry = [string, string, Record<string, number>, string[]];
const marker = '# passport-art ';

function validateEntry(value: unknown): value is GalleryEntry {
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [id, name, palette, rows] = value;
  if (typeof id !== 'string' || !/^local_[a-z0-9_]{1,20}$/.test(id)) return false;
  if (typeof name !== 'string' || !/^[\p{L}\p{N} _-]{1,24}$/u.test(name)) return false;
  if (!palette || typeof palette !== 'object' || Array.isArray(palette)) return false;
  const colors = Object.entries(palette);
  return colors.length > 0 && colors.length <= 20 &&
    colors.every(([key, color]) => /^[0-9A-J]$/.test(key) && Number.isInteger(color) && Number(color) >= 0 && Number(color) <= 0xffffff) &&
    Array.isArray(rows) && rows.length === 48 &&
    rows.every(row => typeof row === 'string' && row.length === 44 && [...row].every(ch => ch === '.' || Object.hasOwn(palette, ch)));
}

function localArt(): GalleryEntry[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem('passport-local-gallery') || '[]');
    return Array.isArray(entries) ? entries.slice(0, 32).filter(validateEntry) : [];
  } catch {
    return [];
  }
}

function embeddedArt(source: string): GalleryEntry[] {
  const entries: GalleryEntry[] = [];
  for (const line of source.split('\n')) {
    if (!line.startsWith(marker)) continue;
    const value: unknown = JSON.parse(line.slice(marker.length));
    if (!validateEntry(value)) throw Error('專案內含無效的自訂素材');
    if (entries.some(entry => entry[0] === value[0])) throw Error('專案內的自訂素材 ID 重複');
    entries.push(value);
  }
  return entries;
}

export function attachLocalArt(ui: string, previous = '') {
  const body = ui.split('\n').filter(line => !line.startsWith(marker)).join('\n');
  const ids = [...new Set([...body.matchAll(/\bgallery_art\(\s*['"](local_[a-z0-9_]{1,20})['"]/g)].map(match => match[1]))];
  const entries = new Map([...localArt(), ...embeddedArt(previous)].map(entry => [entry[0], entry]));
  const metadata = ids.map(id => {
    const entry = entries.get(id);
    if (!entry) throw Error('找不到自訂素材 ' + id);
    return marker + JSON.stringify(entry);
  });
  return [...metadata, body].join('\n');
}
