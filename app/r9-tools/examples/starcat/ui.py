#SPRITES
def sky(t):
    screen.gradient_v(0, 0, 240, 252, 0x141b4d, 0x5b4fb8)
    for i in range(9):
        x = (i * 53 + 17) % 232
        y = (i * 37 + 9) % 150 + 46
        if (t // 300 + i) % 3 == 0:
            screen.pixel(x, y, 0xffffff)
        else:
            screen.pixel(x, y, 0x9aa4ff)
    screen.circle(196, 74, 18, 0xfff1c4)
    screen.circle(204, 68, 16, 0x3a3a96)
    screen.fill_round_rect(-30, 206, 150, 80, 40, 0x2c2f7a)
    screen.fill_round_rect(110, 214, 170, 80, 40, 0x252866)
    screen.fill_rect(0, 252, 240, 68, 0x1a1c45)
    screen.fill_rect(0, 252, 240, 3, 0x8c86ff)
    for i in range(6):
        screen.fill_rect(i * 44 + 8, 262 + (i % 2) * 6, 18, 2, 0x2e2f6e)
def hud():
    screen.fill_round_rect(8, 6, 224, 30, 10, 0x0e1236)
    screen.round_rect(8, 6, 224, 30, 10, 0x4a4fb0)
    safe_text(20, 13, '星星 ' + str(score), 0xffe27a)
    for i in range(3):
        screen.sprite_map(160 + i * 22, 13, SPR_HEART, SPR_HEART_PAL if i < lives else SPR_HEARTOFF_PAL, 2)
def falling(t):
    for s in stars:
        if s[3] == 0:
            screen.sprite_map(s[0], s[1], SPR_STAR, SPR_STAR_PAL, 2)
        else:
            screen.sprite_map(s[0], s[1], SPR_ROCK, SPR_ROCK_PAL, 2)
def cat(x, y, t, sad):
    bob = (t // 160) % 2
    if sad:
        screen.sprite_map(x, y + bob, SPR_CAT, SPR_CATSAD_PAL, 3)
    else:
        screen.sprite_map(x, y + bob, SPR_CAT, SPR_CAT_PAL, 3)
def bottom(action, tip):
    screen.fill_round_rect(16, 260, 208, 26, 12, 0xffd35c)
    caption(265, action, 0x1a1540)
    caption(294, tip, 0xc9c6ff)
def draw():
    t = time.ticks_ms()
    sky(t)
    if scene == 'title':
        caption(54, '小貓接星星', 0xffe27a, 2)
        caption(96, '接住星星，躲開石頭', 0xe6e3ff)
        screen.sprite_map(108, 128, SPR_STAR, SPR_STAR_PAL, 2)
        sparkle(104, 126, t)
        cat(99, 160 + (t // 200) % 3, t, False)
        bottom('確認：開始', '最高分 ' + str(best))
    elif scene == 'play' or scene == 'pause':
        hud()
        falling(t)
        hurt = time.ticks_diff(t, hurt_ms) < 400
        cat(cat_x, 214, t, hurt)
        if time.ticks_diff(t, catch_ms) < 360:
            sparkle(catch_x + 6, 206, t)
            sparkle(catch_x + 18, 198, t + 90)
        if hurt:
            screen.rect(0, 0, 240, 320, 0xff5a6e)
        if scene == 'pause':
            screen.fill_round_rect(30, 104, 180, 96, 16, 0x0e1236)
            screen.round_rect(30, 104, 180, 96, 16, 0xffd35c)
            caption(120, '暫停中', 0xffe27a)
            caption(146, '確認：繼續', 0xffffff)
            caption(170, '上下鍵：回首頁', 0xc9c6ff)
        else:
            caption(294, '上鍵向左、下鍵向右', 0xc9c6ff)
    else:
        screen.fill_round_rect(26, 62, 188, 150, 18, 0x0e1236)
        screen.round_rect(26, 62, 188, 150, 18, 0xffd35c)
        caption(76, '遊戲結束', 0xffe27a, 2)
        caption(118, '這次接到 ' + str(score) + ' 顆', 0xffffff)
        caption(142, '最高紀錄 ' + str(best) + ' 顆', 0x9ff5d6)
        cat(99, 162, t, score < best)
        bottom('確認：再玩一次', '上下鍵：回首頁')
    present()
