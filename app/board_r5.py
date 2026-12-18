from pathlib import Path
import sys,os,subprocess,base64,time
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
sim=root/'wasm/build/official-sim'
out=root/'Passport-R5'/sys.argv[1]
image=out/'game.bin'
if len(sys.argv)>2:
 base=(root/'wasm/build/wifi/wifi-r5.bin').read_bytes()
 target=root/'wasm/build/r5test.bin'
 target.write_bytes(base.ljust(0x200000,b'\xff')+image.read_bytes()[0x200000:])
 image=target
proc=subprocess.Popen(['node','server.mjs','--allow-local-firmware-upload'],cwd=sim,env=dict(os.environ,HOST='127.0.0.1',PORT='4198'),stdout=subprocess.DEVNULL)
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch()
  p=b.new_page()
  p.on('pageerror',lambda e:print(str(e)[:140]))
  p.goto('http://127.0.0.1:4198/')
  p.locator('#simulator-notice button').click(timeout=5000)
  p.wait_for_timeout(1500)
  p.wait_for_selector('#firmware-upload:enabled',timeout=10000)
  p.locator('#firmware-file').set_input_files(image)
  p.locator('#inspector-toggle').click()
  p.locator('[data-debug-tab=uart]').click()
  print(p.locator('#event-log').text_content())
  for i in range(2):
   p.wait_for_timeout(3200)
   logs=p.locator('#uart-output').text_content()
   (out/'uart.txt').write_text(logs,encoding='utf8')
   print(len(logs),logs[-110:])
   def shot(n):
    (out/f'board{n}.png').write_bytes(base64.b64decode(p.locator('#qemu-display').evaluate('c=>c.toDataURL().split(",")[1]')))
   shot(0)
  p.locator('#inspector-close').click()
  for i,k in enumerate('ouoodooooooh',1):
   btn=p.locator('[data-key='+{'o':'OK','u':'UP','d':'DOWN','h':'OK'}[k]+']')
   btn.click(delay=4500 if k=='h' else 230)
   p.wait_for_timeout(1800)
   shot(i)
   print(i,p.locator('#event-log').text_content()[:90])
  p.locator('#inspector-toggle').click()
  p.locator('[data-debug-tab=uart]').click()
  p.wait_for_timeout(350)
  logs=p.locator('#uart-output').text_content()
  (out/'uart.txt').write_text(logs,encoding='utf8')
  print(logs[-350:])
  assert 'Guru Meditation' not in logs and 'Traceback' not in logs and 'R5 MicroPython heap' in logs and logs.count('R5 MicroPython heap')==1
  assert 'R5 longMs=' in logs, 'No hardware long event'
  assert (out/'board0.png').read_bytes()!=(out/'board1.png').read_bytes()
  from PIL import Image,ImageChops
  def compare(f1,f2):
   rect=(15,18,224,302)
   a,b=[Image.open(out/name).convert('RGB').crop(rect) for name in (f1,f2)]
   return sum(max(p)>8 for p in ImageChops.difference(a,b).getdata())/(a.width*a.height)
  diff=compare('board0.png','board12.png')
  print('Home mismatch fraction',diff)
  assert diff<0.04, 'Long press did not return to title'
  if sys.argv[1]!='4':
   for k in (0,1,3,6,9,10,12):
    d=compare(f'{k:02}.png',f'board{k}.png')
    print(k,round(d,5))
    assert d<0.03,'Unexpected scene difference'
  b.close()
finally:
 proc.terminate()
 proc.wait()
