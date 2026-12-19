last_event_ms = -100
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
    return ''
