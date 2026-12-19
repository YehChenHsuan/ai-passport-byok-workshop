def main():
    while True:
        update(read_event())
        draw()
        time.sleep_ms(40)
main()
