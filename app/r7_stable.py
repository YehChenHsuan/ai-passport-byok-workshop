from pathlib import Path
import sys,os,subprocess,base64,time
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
sim=root/'wasm/build/official-sim'
proc=subprocess.Popen(['node','server.mjs','--allow-local-firmware-upload'],cwd=sim,env=dict(os.environ,HOST='127.0.0.1',PORT='4398'),stdout=subprocess.DEVNULL)
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch()
  p=b.new_page()
  p.on('pageerror',lambda e:print(str(e)[:140]))
  p.goto('http://127.0.0.1:4398/')
  p.locator('#simulator-notice button').click(timeout=5000)
  p.wait_for_timeout(1500)
  p.wait_for_selector('#firmware-upload:enabled',timeout=10000)
  for i in map(int,sys.argv[1:]):
   out=root/'Passport-R7'/str(i)/'functional'
   out.mkdir(exist_ok=True)
   p.locator('#firmware-file').set_input_files(out.parent/'game.bin')
   p.wait_for_timeout(4600)
   def shot(n):
    (out/f'board{n}.png').write_bytes(base64.b64decode(p.locator('#qemu-display').evaluate('c=>c.toDataURL().split(",")[1]')))
   shot(40)
   def key(k,ms=210):
    p.locator('[data-key='+k+']').click(delay=ms)
   for turn in range(7):
    key('OK')
    p.wait_for_timeout(840+turn*109)
    key('OK')
    p.wait_for_timeout(1750)
    shot(90+turn)
    green=p.locator('#qemu-display').evaluate('c=>{const r=c.getContext("2d").getImageData(114,187,1,1).data;return r[1]>r[0]+20&&r[1]>r[2]}')
    if green:break
    key('OK',4500)
    p.wait_for_timeout(700)
   print('success pose found',green,turn,flush=True)
   if not green: print("no stable success screenshot",flush=True)
   key('OK',4500)
   p.wait_for_timeout(650)
   p.locator('#inspector-toggle').click()
   p.locator('[data-debug-tab=uart]').click()
   p.wait_for_timeout(400)
   logs=p.locator('#uart-output').text_content()
   (out/'uart.txt').write_text(logs,encoding='utf8')
   print(i,logs[-160:],flush=True)
   p.locator('#inspector-close').click()
   assert 'OverflowError' not in logs and 'Guru Meditation' not in logs and 'Traceback' not in logs and 'R5 longMs=' in logs
  b.close()
finally:
 proc.terminate()
 proc.wait()
