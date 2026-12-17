import { seed, type Sources } from './workspace';

export const poseNames = ['待機', '修理', '成功', '失敗'];
export type FrogArt = { palette: Record<string, number>; poses: string[][] };

export function parseFrogArt(text: string): FrogArt {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw Error('模型未回傳角色 JSON');
  const { palette, poses } = JSON.parse(text.slice(start, end + 1)) as FrogArt;
  const colors = Object.entries(palette || {});
  if (colors.length < 4 || colors.length > 8 ||
      colors.some(([k, v]) => !/^[a-h]$/.test(k) || !Number.isInteger(v) || v < 0 || v > 0xffffff))
    throw Error('角色需要 4–8 個 RGB 整數色');
  if (!Array.isArray(poses) || poses.length !== 4 || new Set(poses.map(r => JSON.stringify(r))).size !== 4)
    throw Error('需要四個不同姿勢');
  for (const rows of poses) {
    if (!Array.isArray(rows) || rows.length !== 16 ||
        rows.some(row => typeof row !== 'string' || (row.length !== 16 && !(row.length >= 14 && row.length < 16 && row.startsWith('.') && row.endsWith('.'))) ||
          [...row].some(c => c !== '.' && !Object.hasOwn(palette,c))))
      throw Error('每個姿勢須為 16×16，僅使用色盤字元與透明點');
    const ink = rows.join('').replaceAll('.', '');
    if (ink.length < 60 || new Set(ink).size < 3) throw Error('有姿勢近乎空白或缺少明暗');
  }
  const padded = poses.map(rows => rows.map(row => {
    const left = Math.floor((16 - row.length) / 2);
    return ('.'.repeat(left) + row).padEnd(16, '.');
  }));
  if (new Set(padded.map(rows => rows.join(''))).size !== 4) throw Error('正規化後的角色姿勢相同');
  return { palette, poses: padded };
}

export const frogBrief = `你是擅長掌機圖像的像素美術師。為原創雨滴修表所畫一隻圓潤的苔綠青蛙修理師，剪影連續、頭身左右各有一眼、大眼黑瞳、腳掌寬。只回 JSON，結構 {"palette":{"a":1714219,"b":3309410,"c":7316535,"d":16119517,"e":15496529},"poses":[["16字符的第一行","共16行"],["修理畫格共16行"],["成功畫格共16行"],["失敗畫格共16行"]]}。
每格恰好16列，每列16個 ASCII 字元，'.'透明，其他字元必須在 palette。至少有 60 個實色像素。a 為深輪廓，b/c 為蛙身暗亮面，d 為眼白或肚皮，e 為工具或亮點。四格共用頭、凸眼、淺腹。待機蹲坐，修理側伸手握斜銅扳手，成功雙手舉過頭並有金色亮點，失敗縮肩閉眼、扳手垂落。四張剪影必須不同。不要輸出程式、Markdown、素材或解釋。`;

export function gearGame(art: FrogArt): Sources {
  return { ...seed, 'state.py': `scene = 'title'
stage = 0
score = 0
phase = 0
gear = 0
cycle = 0
hit = False
speeds = (1, 2, 3)
slots = (4, 20, 12)
widths = (3, 2, 1)

def target():
    return (slots[stage]+cycle*4)%32

def distance(a,b):
    d = abs(a-b)
    return min(d, 32-d)

def update(event):
    global scene, stage, score, phase, gear, cycle, hit
    if event=='back':
        scene='title'
    elif scene=='title' and event=='ok':
        stage=0
        score=0
        phase=0
        gear=0
        scene='play'
    elif scene=='play':
        if event=='up':
            gear=(gear+1)%4
        elif event=='down':
            gear=(gear-1)%4
        elif event=='ok':
            hit=distance((phase+gear*8)%32,target())<=widths[stage]
            if hit:
                score+=1
            scene='feedback'
            return
        phase=(phase+speeds[stage])%32
    elif scene=='feedback' and event=='ok':
        if stage==2:
            scene='done'
        else:
            stage+=1
            phase=0
            scene='play'
    elif scene=='done' and event=='ok':
        cycle=(cycle+1)%8
        scene='title'
`,
  'ui.py': `FROG = ${JSON.stringify(art.poses)}
FROG_COLORS = ${JSON.stringify(art.palette)}
PAPER=0xffedd1
INK=0x322b26
COPPER=0xc47a31
GREEN=0x326b4f
RED=0xb04d40

def frog(pose,x,y,size):
    screen.sprite_map(x,y,FROG[pose],FROG_COLORS,size)

def spark(x,y,color):
    screen.line(x-6,y,x+6,y,color)
    screen.line(x,y-6,x,y+6,color)

def track():
    x=24+6*target()
    screen.fill_rect(24,171,192,16,0xd8b68d)
    screen.fill_rect(max(24,x-6*widths[stage]),168,min(216,x+6*widths[stage]+6)-max(24,x-6*widths[stage]),22,GREEN)
    for n in range(0,32,4):
        screen.line(24+6*n,192,24+6*n,197,INK)
    xy=24+6*((phase+gear*8)%32)
    engine(xy,155,COPPER)

def engine(x,y,color):
    screen.circle(x,y,9,color)
    screen.circle(x,y,3,PAPER)
    screen.fill_rect(x-2,y-13,4,5,color)
    screen.fill_rect(x-2,y+8,4,5,color)

def draw():
    screen.clear(PAPER)
    screen.round_rect(8,8,224,304,14,INK)
    if scene=='title':
        caption(23,'雨滴修表所',INK,2)
        frog(0,80,82,5)
        engine(120,197,COPPER)
        caption(244,'對準綠色缺口',INK)
        caption(282,'確認開始',INK)
    elif scene=='play':
        caption(18,'第'+str(stage+1)+'關  '+str(score)+'/3',INK)
        frog(1,104,65,2)
        track()
        caption(223,'速度 '+str(speeds[stage]),INK)
        caption(278,'上下移 確認鎖定',INK)
    elif scene=='feedback':
        caption(22,'修理成功' if hit else '沒有咬合',INK)
        frog(2 if hit else 3,80,70,5)
        if hit:
            engine(114,192,GREEN)
            engine(132,192,GREEN)
            spark(85,177,COPPER)
            spark(161,177,COPPER)
        else:
            engine(90,193,RED)
            engine(151,205,RED)
            screen.line(114,174,122,186,RED)
            screen.line(122,186,116,195,RED)
            screen.line(116,195,127,205,RED)
        caption(278,'確認看總分' if stage==2 else '確認下一關',INK)
    else:
        caption(21,'今日修理',INK,2)
        frog(2 if score>=2 else 0,80,78,5)
        for i in range(3):
            engine(84+i*36,193,GREEN if i<score else COPPER)
        caption(229,str(score)+'/3',INK,2)
        caption(278,'確認重玩',INK)
    present()
` };
}
