// R9 同構異形精品範例庫（4 種完全不同的核心玩法循環，供模型 read_example 參考）
export interface R9Example {
  name: string;
  title: string;
  coreLoop: string;
  summary: string;
  statePy: string;
  uiPy: string;
}

const EXAMPLES: R9Example[] = [
  {
    name: 'sky_dodge',
    title: '星際閃避',
    coreLoop: 'action_dodge',
    summary: '即時動作閃避：UP/DOWN 控制飛船上下換道閃避隕石，CONFIRM 加速衝刺，長按返回首頁',
    statePy: `scene = 'title'
lane = 1
score = 0
best = 0
rock_x = 240
rock_lane = 1
speed = 6
tick_prev = 0

def update(event):
    global scene, lane, score, best, rock_x, rock_lane, speed, tick_prev
    now = time.ticks_ms()
    if scene == 'title':
        if event == 'ok':
            scene = 'play'
            lane = 1
            score = 0
            rock_x = 240
            rock_lane = 1
            speed = 6
            tick_prev = now
            audio.play_sfx('powerup')
        return
    if scene == 'pause':
        if event == 'ok':
            scene = 'play'
        elif event == 'back':
            scene = 'title'
        return
    if scene == 'result':
        if event == 'ok':
            scene = 'play'
            score = 0
            rock_x = 240
        elif event == 'back':
            scene = 'title'
        return
    if event == 'up' and lane > 0:
        lane -= 1
        audio.play_sfx('jump')
    elif event == 'down' and lane < 2:
        lane += 1
        audio.play_sfx('jump')
    elif event == 'back':
        scene = 'pause'
        return
    elif event == 'ok':
        rock_x -= speed * 2
    if time.ticks_diff(now, tick_prev) >= 40:
        tick_prev = now
        rock_x -= speed
        if rock_x < 56 and rock_x > 20 and rock_lane == lane:
            audio.play_sfx('hit')
            if score > best:
                best = score
            scene = 'result'
        elif rock_x < -20:
            rock_x = 240
            rock_lane = (rock_lane + 1 + (score % 2)) % 3
            score += 10
            speed = min(14, 6 + score // 40)
            audio.play_sfx('coin')`,
    uiPy: `LANES = (92, 148, 204)

def draw():
    t = time.ticks_ms()
    screen.gradient_v(0, 0, 240, 242, 0x0b1636, 0x162958)
    screen.fill_rect(0, 242, 240, 78, 0x091022)
    for y in LANES:
        screen.line(12, y + 14, 228, y + 14, 0x26437a)
    if scene == 'title':
        safe_text(56, 42, '星際閃避', 0xffd166, 2)
        safe_text(24, 90, '上下換道躲避隕石', 0xe2e8f0, 1)
        safe_text(32, 264, '確認：開始飛行', 0x38bdf8, 1)
        safe_text(32, 290, '上/下：切換航道', 0x94a3b8, 1)
    elif scene == 'play':
        label(10, 10, '分數:' + str(score), 0xffd166)
        label(140, 10, '最高:' + str(best), 0x94a3b8)
        sy = LANES[lane]
        screen.fill_round_rect(26, sy - 10, 28, 20, 6, 0x38bdf8)
        screen.fill_rect(46, sy - 4, 10, 8, 0xfef08a)
        ry = LANES[rock_lane]
        screen.circle(rock_x, ry, 13, 0xf97316)
        screen.circle(rock_x - 3, ry - 3, 5, 0xfdba74)
        sparkle(190, 56, t)
        safe_text(14, 264, '上/下：閃避 確認：加速', 0xe2e8f0, 1)
        safe_text(14, 290, '長按確認：暫停', 0x94a3b8, 1)
    elif scene == 'pause':
        safe_text(72, 110, '暫停中', 0xffd166, 2)
        safe_text(32, 264, '確認：繼續', 0x34d399, 1)
        safe_text(32, 290, '長按確認：回首頁', 0x94a3b8, 1)
    else:
        safe_text(64, 70, '航行結束', 0xf87171, 2)
        safe_text(52, 130, '得分：' + str(score), 0xffffff, 1)
        safe_text(52, 160, '最高：' + str(best), 0xffd166, 1)
        safe_text(32, 264, '確認：再玩一次', 0x34d399, 1)
        safe_text(32, 290, '長按確認：回首頁', 0x94a3b8, 1)
    present()`,
  },
  {
    name: 'beat_tap',
    title: '霓虹節拍手',
    coreLoop: 'rhythm_timing',
    summary: '節奏快拍判定：光標在軌道來回移動，進入中央判定框按 CONFIRM 累積連擊',
    statePy: `scene = 'title'
pos = 20
dir_v = 6
score = 0
combo = 0
judge = '準備好了嗎'

def update(event):
    global scene, pos, dir_v, score, combo, judge
    if scene == 'title':
        if event == 'ok':
            scene = 'play'
            score = 0
            combo = 0
            pos = 20
            judge = '抓準節拍!'
            audio.play_sfx('click')
        return
    if scene == 'result':
        if event == 'ok':
            scene = 'play'
            score = 0
            combo = 0
        elif event == 'back':
            scene = 'title'
        return
    if event == 'back':
        scene = 'result'
        return
    if event == 'up':
        dir_v = 5 if dir_v > 0 else -5
    elif event == 'down':
        dir_v = 8 if dir_v > 0 else -8
    elif event == 'ok':
        dist = abs(pos - 120)
        if dist <= 16:
            combo += 1
            score += 30 + combo * 5
            judge = 'PERFECT x' + str(combo)
            audio.play_sfx('win')
        elif dist <= 34:
            combo += 1
            score += 15
            judge = 'GOOD!'
            audio.play_sfx('coin')
        else:
            combo = 0
            judge = 'MISS'
            audio.play_sfx('fail')
    pos += dir_v
    if pos >= 216 or pos <= 24:
        dir_v = -dir_v`,
    uiPy: `def draw():
    screen.gradient_v(0, 0, 240, 242, 0x1a0b2e, 0x3b1254)
    screen.fill_rect(0, 242, 240, 78, 0x10071c)
    if scene == 'title':
        safe_text(52, 48, '霓虹節拍手', 0xf472b6, 2)
        safe_text(22, 108, '光標進綠框按確認得分', 0xe2e8f0, 1)
        safe_text(32, 264, '確認：進入舞台', 0x34d399, 1)
        safe_text(32, 290, '上/下：調快慢', 0x94a3b8, 1)
    elif scene == 'play':
        label(12, 12, '分數:' + str(score), 0xfbbf24)
        label(140, 12, '連擊:' + str(combo), 0x34d399)
        screen.fill_round_rect(18, 132, 204, 28, 10, 0x2a1444)
        screen.fill_round_rect(96, 128, 48, 36, 8, 0x10b981)
        screen.circle(pos, 146, 10, 0xf472b6)
        safe_text(52, 82, judge, 0xffffff, 1)
        safe_text(16, 264, '確認：打擊 上/下：變速', 0xe2e8f0, 1)
        safe_text(16, 290, '長按確認：結算', 0x94a3b8, 1)
    else:
        safe_text(64, 72, '演出結算', 0xfbbf24, 2)
        safe_text(56, 132, '總分：' + str(score), 0xffffff, 1)
        safe_text(32, 264, '確認：再玩一次', 0x34d399, 1)
        safe_text(32, 290, '長按確認：回首頁', 0x94a3b8, 1)
    present()`,
  },
  {
    name: 'dungeon_step',
    title: '遺跡尋鑰',
    coreLoop: 'spatial_grid',
    summary: '網格空間探索：UP/DOWN 切換方向、CONFIRM 前進一格，收集鑰匙開啟寶箱',
    statePy: `scene = 'title'
px = 0
py = 1
facing = 0
has_key = False
steps = 0
DIRS = ((1, 0), (0, 1), (-1, 0), (0, -1))

def update(event):
    global scene, px, py, facing, has_key, steps
    if scene == 'title':
        if event == 'ok':
            scene = 'play'
            px = 0
            py = 1
            facing = 0
            has_key = False
            steps = 0
            audio.play_sfx('click')
        return
    if scene == 'result':
        if event == 'ok':
            scene = 'title'
        return
    if event == 'back':
        scene = 'title'
        return
    if event == 'up':
        facing = (facing - 1) % 4
        audio.play_sfx('click')
    elif event == 'down':
        facing = (facing + 1) % 4
        audio.play_sfx('click')
    elif event == 'ok':
        dx, dy = DIRS[facing]
        nx = max(0, min(4, px + dx))
        ny = max(0, min(4, py + dy))
        if (nx, ny) != (2, 1) and (nx, ny) != (2, 2):
            px, py = nx, ny
            steps += 1
            audio.play_sfx('jump')
            if (px, py) == (1, 3) and not has_key:
                has_key = True
                audio.play_sfx('coin')
            elif (px, py) == (4, 3) and has_key:
                audio.play_sfx('win')
                scene = 'result'`,
    uiPy: `NAMES = ('右', '下', '左', '上')

def draw():
    screen.gradient_v(0, 0, 240, 242, 0x102820, 0x071510)
    screen.fill_rect(0, 242, 240, 78, 0x06100c)
    if scene == 'title':
        safe_text(56, 48, '遺跡尋鑰', 0x8de7a5, 2)
        safe_text(22, 108, '拿取鑰匙再前往右下寶箱', 0xe2e8f0, 1)
        safe_text(32, 264, '確認：踏入遺跡', 0x34d399, 1)
        safe_text(32, 290, '上/下：轉向 確認：走', 0x94a3b8, 1)
    elif scene == 'play':
        label(10, 10, '步數:' + str(steps), 0xe2e8f0)
        label(126, 10, '方向:' + NAMES[facing], 0xfbbf24)
        for gy in range(5):
            for gx in range(5):
                cx = 36 + gx * 34
                cy = 52 + gy * 34
                wall = (gx, gy) in ((2, 1), (2, 2))
                screen.fill_round_rect(cx, cy, 30, 30, 5, 0x334155 if wall else 0x16382b)
                if (gx, gy) == (1, 3) and not has_key:
                    screen.circle(cx + 15, cy + 15, 7, 0xfbbf24)
                if (gx, gy) == (4, 3):
                    screen.fill_rect(cx + 7, cy + 8, 16, 14, 0xf59e0b if has_key else 0x64748b)
                if (gx, gy) == (px, py):
                    screen.circle(cx + 15, cy + 15, 9, 0x38bdf8)
        safe_text(14, 264, '上/下：轉向 確認：前進一步', 0xe2e8f0, 1)
        safe_text(14, 290, '長按確認：回首頁', 0x94a3b8, 1)
    else:
        safe_text(56, 80, '成功開箱!', 0xfbbf24, 2)
        safe_text(52, 136, '總步數：' + str(steps), 0xffffff, 1)
        safe_text(32, 264, '確認：回首頁', 0x34d399, 1)
        safe_text(32, 290, '—', 0x64748b, 1)
    present()`,
  },
  {
    name: 'focus_timer',
    title: '極簡專注鐘',
    coreLoop: 'dynamic_tool',
    summary: '動態儀表工具：UP/DOWN 調整專注分鐘數，CONFIRM 開始/暫停倒數，歸零響鈴',
    statePy: `scene = 'title'
mins = 5
remain_ms = 300000
running = False
last_ms = 0

def update(event):
    global scene, mins, remain_ms, running, last_ms
    now = time.ticks_ms()
    if scene == 'title':
        if event == 'up':
            mins = min(45, mins + 5)
            remain_ms = mins * 60000
            audio.play_sfx('click')
        elif event == 'down':
            mins = max(1, mins - 5)
            remain_ms = mins * 60000
            audio.play_sfx('click')
        elif event == 'ok':
            scene = 'play'
            running = True
            last_ms = now
            audio.play_sfx('powerup')
        return
    if scene == 'result':
        if event == 'ok' or event == 'back':
            scene = 'title'
            remain_ms = mins * 60000
        return
    if event == 'back':
        running = False
        scene = 'title'
        return
    if event == 'ok':
        running = not running
        last_ms = now
        audio.play_sfx('click')
    if running:
        dt = time.ticks_diff(now, last_ms)
        last_ms = now
        remain_ms = max(0, remain_ms - dt)
        if remain_ms == 0:
            running = False
            audio.play_sfx('win')
            scene = 'result'`,
    uiPy: `def draw():
    screen.gradient_v(0, 0, 240, 242, 0x162238, 0x0b1220)
    screen.fill_rect(0, 242, 240, 78, 0x080d18)
    if scene == 'title':
        safe_text(44, 48, '極簡專注鐘', 0x38bdf8, 2)
        safe_text(64, 120, str(mins) + ' 分鐘', 0xfbbf24, 2)
        safe_text(22, 264, '上/下：調時間 確認：啟動', 0xe2e8f0, 1)
        safe_text(22, 290, '—', 0x64748b, 1)
    elif scene == 'play':
        sec = (remain_ms + 999) // 1000
        mm = sec // 60
        ss = sec % 60
        txt = ('0' + str(mm))[-2:] + ':' + ('0' + str(ss))[-2:]
        safe_text(64, 90, txt, 0xffffff, 2)
        meter(24, 154, 192, remain_ms, max(1, mins * 60000))
        safe_text(74, 188, '專注中' if running else '已暫停', 0x34d399 if running else 0xfbbf24, 1)
        safe_text(20, 264, '確認：暫停/繼續', 0xe2e8f0, 1)
        safe_text(20, 290, '長按確認：重置回首頁', 0x94a3b8, 1)
    else:
        safe_text(56, 96, '專注完成!', 0x34d399, 2)
        safe_text(32, 264, '確認：回首頁', 0x38bdf8, 1)
        safe_text(32, 290, '—', 0x64748b, 1)
    present()`,
  },
];

export function listExampleSummaries(): Array<{ name: string; title: string; coreLoop: string; summary: string }> {
  return EXAMPLES.map(({ name, title, coreLoop, summary }) => ({ name, title, coreLoop, summary }));
}

export function getExample(name: string): R9Example | undefined {
  return EXAMPLES.find((e) => e.name === name);
}
