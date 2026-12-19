scene = 'title'
score = 0
best = 0
lives = 3
cat_x = 96
stars = []
next_ms = 0
hurt_ms = -9999
catch_ms = -9999
catch_x = 0
seed_v = 7
def rand(n):
    global seed_v
    seed_v = (seed_v * 75 + 74) % 65537
    return seed_v % n
def load_best():
    global best
    raw = nvs.get('starcat', 'best')
    if raw:
        parts = raw.split(':')
        if len(parts) == 3 and parts[0] == 'v1' and int(parts[2]) == int(parts[1]) % 97:
            best = int(parts[1])
def save_best():
    nvs.set('starcat', 'best', 'v1:' + str(best) + ':' + str(best % 97))
def reset():
    global score, lives, cat_x, stars, next_ms
    score = 0
    lives = 3
    cat_x = 96
    stars = []
    next_ms = time.ticks_ms() + 150
def step_play(now):
    global next_ms, score, lives, scene, best, hurt_ms, catch_ms, catch_x
    if time.ticks_diff(now, next_ms) >= 0 and len(stars) < 6:
        kind = 1 if rand(10) < 3 else 0
        stars.append([12 + rand(200), 44, 3 + min(5, score // 6) + rand(2), kind])
        next_ms = now + max(320, 760 - score * 12)
    for s in stars[:]:
        s[1] += s[2]
        if s[1] > 226 and s[1] < 262 and s[0] + 14 > cat_x and s[0] < cat_x + 44:
            stars.remove(s)
            if s[3] == 0:
                score += 1
                catch_ms = now
                catch_x = s[0]
                audio.play_sfx('coin')
            else:
                lives -= 1
                hurt_ms = now
                audio.play_sfx('hit')
        elif s[1] > 262:
            stars.remove(s)
    if lives <= 0:
        scene = 'result'
        if score > best:
            best = score
            save_best()
            audio.play_sfx('win')
        else:
            audio.play_sfx('fail')
def update(event):
    global scene, cat_x
    now = time.ticks_ms()
    if event == 'back':
        scene = 'title'
        audio.play_sfx('click')
        return
    if scene == 'title':
        if event == 'ok':
            reset()
            scene = 'play'
            audio.play_sfx('powerup')
    elif scene == 'pause':
        if event == 'ok':
            scene = 'play'
            audio.play_sfx('click')
        elif event == 'up' or event == 'down':
            scene = 'title'
    elif scene == 'result':
        if event == 'ok':
            reset()
            scene = 'play'
            audio.play_sfx('powerup')
        elif event == 'up' or event == 'down':
            scene = 'title'
    elif scene == 'play':
        if event == 'ok':
            scene = 'pause'
            audio.play_sfx('click')
            return
        if event == 'up' or keys.is_down(keys.UP):
            cat_x = max(6, cat_x - 7)
        if event == 'down' or keys.is_down(keys.DOWN):
            cat_x = min(192, cat_x + 7)
        step_play(now)
load_best()
