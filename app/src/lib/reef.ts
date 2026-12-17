import { seed, type Sources } from './workspace';

export const reef: Sources = {
  ...seed,
  'state.py': `scene = 'title'
score = 0
turn = 0
cursor = 1
treasure = 0
hit = False
def update(event):
    global scene, score, turn, cursor, treasure, hit
    if event == 'back':
        scene = 'title'
    elif scene == 'play':
        if event == 'up' or event == 'down':
            cursor = (cursor + (1 if event == 'down' else 2)) % 3
            audio.play_sfx('click')
        elif event == 'ok':
            hit = cursor == treasure
            if hit:
                score += 10
            audio.play_sfx('coin' if hit else 'fail')
            scene = 'feedback'
    elif event == 'ok':
        if scene == 'feedback':
            turn += 1
            if turn == 3:
                scene = 'result'
                audio.play_sfx('win')
                return
        else:
            score = 0
            turn = 0
        cursor = 1
        treasure = (time.ticks_ms() // 40 + turn) % 3
        scene = 'play'`,
  'ui.py': `gold = 0xffd454
ice = 0xacfff2
navy = 0x071b38
def center(y, text, fg, scale=1):
    w = 0
    for c in text:
        w += 8 if ord(c) < 128 else 16
    screen.text((240-w*scale)//2,y,text,fg,scale)
def sea(t):
    screen.gradient_v(0,0,240,240,0x08638a,0x071738)
    screen.fill_rect(0,240,240,80,navy)
    for i in range(9):
        x = (i*71+12)%240
        y = 222-(i*83+t//48)%218
        screen.circle(x,y,2+i%2,0x359cb5)
        screen.circle(x,y,1+i%2,0x0c4d71)
    for i in range(12):
        x = i*22
        screen.circle(x,239,14+(i*9)%12,0x083152)
        if i<2 or i>9:
            for j in range(3):
                screen.line(x,238,x+7*j-8,192+(i*7+j*13)%32,0x3abca2)
    screen.fill_rect(0,238,240,3,0x0f5066)
def submarine(x,y):
    screen.fill_rect(x-18,y-22,7,15,gold)
    screen.fill_rect(x-18,y-24,17,6,0xff804e)
    screen.fill_round_rect(x-36,y-12,72,34,14,0xb64d2a)
    screen.fill_round_rect(x-36,y-14,72,29,13,gold)
    screen.fill_rect(x-21,y-10,32,3,0xfff3bd)
    screen.fill_rect(x-43,y,9,5,0xe28136)
    screen.fill_round_rect(x-47,y-9,6,23,3,0xff7961)
    for j in range(2):
        a = x-12+j*22
        screen.circle(a,y+2,9,navy)
        screen.circle(a,y+2,7,0x42d5df)
        screen.circle(a+2,y+2,3,navy)
        screen.circle(a-2,y-1,2,0xffffff)
    screen.fill_rect(x+28,y,6,6,0xfff6d8)
def chest(x,y,opened):
    screen.fill_round_rect(x-20,y-10,40,28,4,0x88382b)
    screen.fill_round_rect(x-20,y-15,40,15,5,0xef8233)
    screen.fill_rect(x-18,y-12,36,3,0xffb643)
    for a in [-16,11]:
        screen.fill_rect(x+a,y-13,5,29,gold)
    screen.fill_rect(x-20,y-2,40,4,gold)
    screen.fill_rect(x-4,y-3,8,10,0xffec94)
    screen.fill_rect(x-1,y,3,4,navy)
    if opened:
        screen.fill_rect(x-18,y-12,36,10,navy)
def draw():
    t = time.ticks_ms()
    sea(t)
    if scene == 'title' or scene == 'result':
        center(20,'珊 瑚 灣    /    03',ice)
        center(49,'海底尋寶' if scene == 'title' else '尋寶完成',gold,2)
        submarine(120,119+abs((t//100)%12-6))
        for i in range(3):
            x = 44+i*76
            screen.circle(x,165,5,0xff7863)
            screen.line(x-9,161,x-9,169,gold)
            screen.pixel(x+2,164,navy)
        if scene == 'title':
            center(187,'找到閃光的寶箱',0xffffff)
            center(211,'共三回合  每次加十分',ice)
        else:
            center(185,'得分 '+str(score)+' / 30',0xffffff)
            meter(40,216,160,score,30)
        screen.fill_round_rect(28,254,184,42,14,gold)
        center(267,'確認開始' if scene == 'title' else '確認重玩',navy)
        if scene == 'result':
            center(300,'長按確認回首頁',ice)
    else:
        safe_text(18,14,'回合 '+str(turn+1)+'/3',0xffffff)
        safe_text(151,14,'分數 '+str(score),gold)
        meter(18,38,204,turn+1,3)
        submarine(120,83)
        playing = scene == 'play'
        center(118,'選有星光的寶箱' if playing else ('找到了  +10' if hit else '落空了  +0'),gold if playing or hit else 0xffbfa3)
        for i in range(3):
            x = 48+i*72
            if i == cursor:
                screen.fill_round_rect(x-29,157,58,56,10,0x125570)
                screen.round_rect(x-29,157,58,56,10,ice)
                screen.round_rect(x-28,158,56,54,9,ice)
            chest(x,183,not playing and i==cursor)
            if i == treasure:
                sparkle(x,150,t)
                sparkle(x+10,145,t+240)
        if playing:
            center(248,'上鍵向左  下鍵向右',ice)
            center(271,'確認開箱',gold)
        else:
            center(258,'確認看總分' if turn==2 else '確認下一回合',gold)
        center(295,'長按確認回首頁',ice)
    present()`,
};
