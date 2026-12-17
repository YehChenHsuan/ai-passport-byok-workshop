import { seed, type Sources } from './workspace';
export const examples = [
  ['星光快拍', '光點進入黃框時確認', 2],
  ['心算挑戰', '選出正確的答案', 3],
  ['森林夥伴', '照顧夥伴的三種需求', 1],
  ['天空閃避', '避開紅色落石', 4],
  ['城市計次', '確認加一，達標完成', 5],
] as const;

// Each sketch injects just its own state transition and play field.
export function sketch(index: number, level = 2, alternate = false): Sources {
  const [title, hint, theme] = examples[index];
  const rule = [
    `    if event=='up' or event=='down':
        speed=1 if event=='up' else 2
    if event=='ok':
        finish(abs(dot()-120)<=window)`,
    `    choose(event)
    if event=='ok':
        finish(cursor==answer())`,
    `    choose(event)
    if event=='ok':
        finish(cursor==need())`,
    `    choose(event)
    if elapsed()>=duration:
        finish(cursor!=lane())`,
    `    if event=='up':
        score=0
    elif event=='down':
        score=max(0,score-1)
    elif event=='ok':
        score+=1
        cue(1)
        if score>=goal:
            scene='result'`,
  ][index];
  const field = [
    `    caption(56,'黃框內按確認',0xffffff)
    screen.fill_rect(24,146,192,4,0xffffff)
    screen.round_rect(120-window,129,window*2,38,6,0xffcc44)
    screen.circle(dot(),148,7,0x72ffe2)
    instructions('確認快拍','上慢下快　長按返回')`,
    `    caption(70,str(left())+' + '+str(right())+' = ?',0xffffff,2)
    for i in range(3):
        x=48+72*i
        badge(x,166,cursor==i)
        safe_text(x-8,158,str(left()+right()+i-answer()),0xffffff,1)
    instructions('確認作答','上左下右　長按返回')`,
    `    caption(48,['我餓了','想睡覺','想玩耍'][need()],0xffffff)
    emblem(120,104,now)
    for i in range(3):
        x=48+72*i
        badge(x,176,cursor==i)
        safe_text(x-16,168,['餵食','休息','遊戲'][i],0xffffff,1)
    instructions('確認照顧','上左下右　長按返回')`,
    `    for i in range(3):
        screen.line(48+72*i,56,48+72*i,226,0x3f83ac)
    screen.circle(48+72*lane(),56+elapsed()*144//duration,12,0xff5949)
    emblem(48+72*cursor,199,now)
    instructions('避開紅色落石','上左下右　長按返回')`,
    `    emblem(120,85,now)
    caption(132,str(score)+' / '+str(goal),0xffffff,2)
    meter(32,196,176,score,goal)
    instructions('確認加一　長按返回','上歸零　下減一')`,
  ][index];
  const formula = [
    'def dot():\n    return 26+abs((elapsed()*speed//' + (11 - level * 2) + ')%376-188)',
    'def left():\n    return 6+turn*2+level\ndef right():\n    return 3+turn+level\ndef answer():\n    return (turn*2+theme)%3',
    'def need():\n    return (turn+theme)%3',
    'def lane():\n    return (turn*2+theme)%3',
    '',
  ][index];
  const code = `scene='title'
turn=0
score=0
cursor=1
speed=1
start=0
hit=False
level=${level}
theme=${alternate ? (theme + 3) % 6 : theme}
goal=3+level*2
duration=2600-level*400
window=32-level*5
def elapsed():
    return time.ticks_diff(time.ticks_ms(),start)
${formula}
def choose(event):
    global cursor
    if event=='up' or event=='down':
        cursor=(cursor+(1 if event=='down' else 2))%3
        cue(0)
def finish(good):
    global hit,score,scene,start
    hit=good
    if good:
        score+=10
    cue(1 if good else 6)
    scene='feedback'
    start=time.ticks_ms()
def update(event):
    global scene,turn,score,cursor,speed,start
    if event=='back':
        scene='title'
        return
    if scene!='play':
        if event=='ok':
            if scene=='feedback':
                turn+=1
                if turn>=3:
                    scene='result'
                    return
            else:
                score=0
                turn=0
            cursor=1
            start=time.ticks_ms()
            scene='play'
        return
${rule}`;
  const scenery = [
    `    screen.gradient_v(0,0,240,320,0x110e31,0x462171)
    for i in range(16):
        screen.fill_rect(12+i*37%213,40+i*71%184,2,2,0x8ecfff)
    for x in (16,202):
        for y in (94,204):
            screen.fill_rect(x,y,22,3,accent)
            screen.fill_rect(x if x==16 else x+19,y if y==94 else y-16,3,19,accent)`,
    `    screen.fill_rect(0,0,240,320,0x12453f)
    for y in range(44,230,23):
        screen.line(10,y,229,y,0x22564c)
    screen.fill_rect(0,227,240,8,0xb97744)
    screen.fill_rect(154,222,30,5,0xfffcda)
    screen.fill_rect(190,215,33,12,0x894630)`,
    `    screen.gradient_v(0,0,240,320,0x103d36,0x529758)
    for x in (13,226):
        screen.fill_rect(x-6,0,12,233,0x553931)
        for y in range(45,210,36):
            screen.circle(x,y,13,0x277653)
    screen.fill_rect(0,219,240,101,0x193d30)`,
    `    screen.gradient_v(0,0,240,320,0x123862,0x358db4)
    for i in range(5):
        x=19+i*50
        y=219-i%3*9
        screen.circle(x,y,18,0xa9deed)
    screen.fill_rect(0,224,240,96,0x0f2645)`,
    `    screen.fill_rect(0,0,240,320,0x101922)
    for i in range(14):
        h=12+(i*31)%45
        screen.fill_rect(8+16*i,112-h,13,h,0x315464)
        screen.fill_rect(11+16*i,116-h,4,4,accent)
    screen.fill_rect(10,115,220,2,accent)`,
  ][index];
  const icon = [
    `    for r in (40,29,12):
        screen.circle(x,y,r,accent if r!=29 else 0x222054)
    screen.circle(x+15,y-14,6,0xffffff)`,
    `    for d in (-1,1):
        screen.fill_rect(x+31*d-26,y-28,52,57,0xffedc9)
        for j in range(4):
            screen.fill_rect(x+31*d-17,y-17+j*10,34,3,0x427676)`,
    `    for d in (-1,1):
        screen.circle(x+d*21,y-16,11,0xc87745)
    screen.circle(x,y,27,0xffb95c)
    screen.circle(x,y+9,13,0xffedbc)
    for d in (-1,1):
        screen.circle(x+d*11,y-4,3,0x291c29)
    screen.circle(x,y+5,4,0x422836)`,
    `    for i in range(6):
        screen.fill_rect(x-3-i*3,y-9+i*3,7+i*6,3,accent)
    screen.fill_round_rect(x-5,y-21,11,37,5,0xffffff)
    screen.fill_rect(x-3,y-11,7,9,0x1c4677)
    screen.fill_rect(x-2,y+16,5,6+t//120%5,0xff922e)`,
    `    for i in range(9):
        screen.fill_rect(x-43+i*10,y+9-i*3,7,8+i*3,accent)`,
  ][index];
  const hud = [
    `        screen.circle(24,21,5,0xff5477)
        safe_text(36,13,'快拍 '+str(turn+1)+'/3',accent)
        safe_text(156,13,str(score)+' 分',0xffffff)`,
    `        screen.line(16,36,223,36,0x9ac8b6)
        safe_text(21,13,'第 '+str(turn+1)+' 題',0xffffff)
        safe_text(145,13,'得分 '+str(score),accent)`,
    `        screen.fill_round_rect(42,7,156,30,12,0x543026)
        caption(14,'照顧 '+str(turn+1)+'/3  '+str(score)+'分',accent)`,
    `        for i in range(3):
            screen.fill_rect(20+20*i,16,15,8,accent if i<=turn else 0x557999)
        safe_text(90,12,'航段 '+str(turn+1)+'  '+str(score)+'分',0xffffff)`,
    `        caption(17,'目標  '+str(goal)+'  次',accent)`,
  ][index];
  const footer = [
    `    screen.fill_round_rect(53,245,134,34,17,accent)
    caption(254,action,0x17143e)
    for x in (23,197):
        screen.fill_rect(x,260,20,2,accent)`,
    `    screen.fill_rect(0,235,240,85,0x103931)
    caption(249,action,accent)
    screen.line(73,270,167,270,accent)`,
    `    screen.fill_round_rect(34,240,172,39,9,0x784526)
    for x in (44,196):
        screen.circle(x,258,3,0xffdc92)
    caption(251,action,0xfff2ce)`,
    `    for i in range(3):
        screen.line(18+i*6,249,25+i*6,257,accent)
        screen.line(221-i*6,249,214-i*6,257,accent)
    caption(247,action,accent)
    screen.fill_rect(37,271,166,2,0x478bb6)`,
    `    screen.fill_rect(18,241,4,34,accent)
    safe_text(31,250,action,accent)`,
  ][index];
  const ui = `def draw():
    global accent
    now=time.ticks_ms()
    accent=0x${['64ffe2','ffdd91','ffe494','ffdb70','60f4bf'][index]} if theme==${theme} else 0xffaed6
${scenery}
    if scene=='title' or scene=='result':
        caption(31,'${title}' if scene=='title' else '挑戰完成',accent,2)
        emblem(120,125,now)
        caption(185,'${hint}' if scene=='title' else '總計 '+str(score),0xffffff)
        instructions('確認開始' if scene=='title' else '確認重玩','長按確認回首頁')
    elif scene=='feedback':
        caption(47,'成功 +10' if hit else '再試一次',0xffffff,2)
        emblem(120,132,now)
        if hit:
            burst(173,115,elapsed())
        caption(193,'分數 '+str(score),0xffdf64)
        instructions('確認看結果' if turn==2 else '確認下一回合','長按確認回首頁')
    else:
${hud}
        playfield(now)
    present()
def playfield(now):
${field}
def emblem(x,y,t):
${icon}
def instructions(action,tip):
${footer}
    caption(288,tip,0xffffff)`;
  return { ...seed, 'state.py': code, 'ui.py': ui };
}
