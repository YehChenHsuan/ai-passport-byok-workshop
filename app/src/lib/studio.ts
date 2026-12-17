import { visualDirection } from './visualDirection';
// Only referenced helpers enter the device bundle. Keep these self-contained.
const art = {
  backdrop: `def backdrop(theme,t):
    palettes = ((0x076893,0x071832,0x2ca7bc),(0x124c54,0x071f32,0x55be89),(0x372670,0x101330,0x9c8dea),(0x923f57,0x311a42,0xffa964),(0x165891,0x102342,0x75cade),(0x244755,0x0e1826,0x5bd1c7))
    a,b,c = palettes[theme%6]
    screen.gradient_v(0,0,240,242,a,b)
    screen.fill_rect(0,242,240,78,b)
    for i in range(8):
        x = (23+i*89)%238
        y = 222-(i*67+t//85)%180
        if theme==2:
            sparkle(x,y,t+i*111)
        elif theme==0:
            screen.circle(x,y,3,c)
            screen.circle(x,y,2,b)
        else:
            screen.circle(x,y,1,c)
    for i in range(6):
        x = i*44
        if theme==1:
            screen.line(x,241,x,217,b)
            screen.circle(x,215,10,c)
        elif theme==4:
            screen.fill_round_rect(x,220,34,9,4,c)
            screen.circle(x+15,219,7,c)
        elif theme==5:
            screen.fill_rect(x,215+i%3*6,35,22,b)
            screen.fill_rect(x+5,222+i%3*6,4,3,c)
        else:
            screen.circle(x,243,14+i%3*4,b)
    screen.fill_rect(0,240,240,2,c)`,
  mascot: `def mascot(kind,x,y,t):
    y += abs((t//110)%8-4)-2
    color=(0xffca43,0xff9476,0x69dfee,0xb299ff,0x8de7a5,0xf698b9)[kind%6]
    dark=0x10243d
    if kind in (1,4,5):
        for side in (-1,1):
            screen.circle(x+side*16,y-14,8,color)
            screen.circle(x+side*16,y-14,4,0xffd6b0)
    else:
        screen.fill_rect(x-2,y-24,4,12,color)
        screen.circle(x,y-24,4,0xff784e)
    if kind==0:
        screen.fill_rect(x-35,y-2,10,5,color)
        screen.fill_round_rect(x-38,y-9,5,19,2,0xff8545)
    if kind==3:
        for d in (-1,1):
            screen.circle(x+d*24,y+3,7,0xf1775f)
    screen.fill_round_rect(x-25,y-14,50,34,13,dark)
    screen.fill_round_rect(x-25,y-17,50,32,13,color)
    screen.fill_round_rect(x-15,y-14,21,3,1,0xfff2cb)
    for d in (-1,1):
        xx=x+10*d
        screen.circle(xx,y,7,dark)
        screen.circle(xx,y,5,0x53cede)
        screen.circle(xx+1,y,3,dark)
        screen.circle(xx-1,y-2,1,0xffffff)
    screen.line(x-3,y+8,x+3,y+8,dark)`,
  caption: `def caption(y,text,fg,scale=1):
    w=0
    for c in text:
        w+=8 if ord(c)<128 else 16
    safe_text((240-w*scale)//2,y,text,fg,scale)`,
  controls: `def controls(action,tip):
    screen.fill_round_rect(16,250,208,32,12,0xffd35c)
    caption(258,action,0x101930)
    caption(291,tip,0xc5f6ff)`,
  badge: `def badge(x,y,active):
    color=0xffdb65 if active else 0x518ab2
    screen.round_rect(x-28,y-21,56,42,9,color)
    if active:
        screen.round_rect(x-27,y-20,54,40,8,color)
        screen.circle(x,y+27,3,color)`,
  burst: `def burst(x,y,age):
    if 0<=age<520:
        d=4+age//24
        for i in (-1,1):
            sparkle(x+i*d,y-d,age)
            sparkle(x+i*d,y+d,age)`,
  cue: `def cue(event):
    audio.play_sfx(('click','coin','jump','powerup','hit','win','fail')[event%7])`,
};
export function artFor(code: string) {
  const needs = (name: string) =>
    new RegExp('\\b' + name + '\\s*\\(').test(code) &&
    !new RegExp('^def ' + name + '\\s*\\(', 'm').test(code);
  return Object.entries(art)
    .filter(
      ([name]) =>
        needs(name) || (name === 'caption' && needs('controls') && !/^def caption\s*\(/m.test(code)),
    )
    .map(([, v]) => v);
}
export function styleBrief(prompt: string) {
  const theme = [
    /海|水族|潛水|魚/,
    /森林|花|寵物|植物/,
    /星|月|宇宙|太空/,
    /火|夕陽|沙漠/,
    /飛|天空|雲/,
    /城市|計時|工具/,
  ].findIndex((p) => p.test(prompt));
  const candidates = [
    [/閃避|賽車|飛行|競速/, '霓虹駕駛艙或航空儀表。側邊速度尺、收斂跑道、跑道線提示左右。'],
    [/心算|問答|測驗|單字/, '手繪黑板或明亮圖鑑。題目留白，答案用帶有選中符號的紙籤，頁碼放角落。'],
    [/養成|夥伴|寵物|照顧/, '林間繪本或黏土庭院。角色表情解釋需求，水滴或果實代替通用狀態條，木牌列出動作。'],
    [/計次|計時|碼表|番茄鐘/, '瑞士極簡海報或復古數位儀表。讓大字數值成為主體，刻度表達進度，底部用細線切分按鍵。'],
    [/節奏|快拍|反應/, '日系夏空或彩色街機。讓音軌或瞄準線成為主構圖，節拍燈置於靠近判定區，確認鍵有短促高亮。'],
    [/探索|迷宮|尋寶|闖關/, '像素遺跡或剪紙地圖。核心目標用異色輪廓與符號，角落標出背包與方向，避免裝飾擋住路徑。'],
    [/呼吸|放鬆|冥想|專注/, '黏土療癒或水彩留白。呼吸環或逐亮圓點作進度，中央保留安靜空間，小字放獨立區。'],
    [/故事|劇情|閱讀|分支/, '版畫劇場或漫畫分鏡。使用前後景剪影，把對話放在高對比色塊中，分支選項分行並用箭頭。'],
    [/月相|星象|觀星|太空/, '古金星盤或太空工程圖。軌道與刻度呈現數值，控制提示沿底緣排開。'],
    [/拼圖|配對|消除|排列/, '彩窗鑲嵌或幾何紙拼。選中格用雙框，元素形狀與顏色都能辨別，分數放單側。'],
  ] as const;
  const explicit = visualDirection(prompt);
  const matches = candidates.filter(([pattern]) => pattern.test(prompt)).slice(0, 2);
  const brief = explicit || ('依玩法自行選一種視覺方向，也可設計更貼切的新風格。沒有指定畫風時，優先考慮以下設計。' +
    (matches.length ? matches.map(([, idea]) => idea).join(' ') :
      '看用途選畫冊、復古印刷或極簡儀表。選定一個主視覺、一套配色與一種按鍵提示造型，讓首頁和操作頁呼應。'));
  return (
    'R6 美術參考。整數中間值須在正負 1073741823 內，禁止使用 1103515245 或 0x7fffffff。使用者指定的畫風優先。頂部狀態與底部操作提示配合題材自繪，例如街機用燈號、自然用木牌、儀表用刻度。避免套用 controls，操作提示需清楚寫出按鍵。' + brief +
    '。標題畫面預告玩法，進入遊戲後讓出操作空間。自行選擇主色、構圖、角色輪廓和提示位置，避免固定黃按鈕和中央吉祥物。可用 screen.fill_rect、screen.line 等自行繪製。以下函式按需選用，不要自行定義或匯入。主題與角色索引 0海洋潛艇、1森林動物、2太空機器人、3夕陽火箭、4天空精靈、5城市伙伴。動態背景 backdrop(theme,t)，角色 mascot(kind,x,y,t) 預留 80×58，caption(y,text,fg,scale=1) 置中，controls(action,tip) 底部兩行各限12個中文字，badge(x,y,active) 選框，burst(x,y,age) 只傳事件後毫秒，cue(event) 只在切換時觸發 0點擊 1得分 2跳躍 3升級 4撞擊 5獲勝 6失敗。先說明目標與提示符號，再教操作。可選背景 backdrop(' + Math.max(0, theme) + ',t)。'
  );
}
