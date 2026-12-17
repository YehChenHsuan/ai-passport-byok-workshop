import gallery from './passportGallery.json';

export function galleryCode(source: string) {
  const ids = Array.from(source.matchAll(/\bgallery_art\(\s*['"]([a-z]+)['"]/g), match => match[1]);
  const entries = gallery.filter(([id]) => ids.includes(id as string));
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
  return 'R6 已內建 ImageGen 插畫。邀請使用 gallery_art("素材ID",54,64) 畫在主舞台，尺寸132×144，先畫背景再畫圖，狀態與按鍵提示用程式繪製並保留間距。僅用文字常數 ID，每作最多兩張，不必自行定義或回傳素材。素材：' + gallery.map(([id, title]) => id + ' ' + title).join('、');
}
