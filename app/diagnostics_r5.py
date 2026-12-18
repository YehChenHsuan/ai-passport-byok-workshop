from pathlib import Path
import sys,os,subprocess,base64,time
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
sim=root/'wasm/build/official-sim'
import struct,json,re
out=root/'Passport-R5'/'diagnostics'
out.mkdir(parents=True,exist_ok=True)
base=(root/'app/public/bins/wifi-base.bin').read_bytes()
def test_image(name,src):
 code=src.encode()
 payload=struct.pack('<4sHHH7sI',b'AIPB',1,1,7,b'main.py',len(code))+code
 path=root/'wasm/build'/('test-'+name+'.bin')
 path.write_bytes(base.ljust(0x200000,b'\xff')+payload)
 return path
head="import time\nfrom passport_sdk import screen,keys\nscreen.clear(0x2288aa)\nscreen.flush()\n"
loop="while True:\n    time.sleep_ms(40)\n"
cases={
 'boot':head+loop,
 'stress':head+"""for game in range(100):
    for state in range(10):
        items = [str(i) + str(game) for i in range(30)]
        if len(items)!=30:
            raise ValueError()
    screen.fill_rect(game,100,3,4,0xffffff)
    screen.flush()
    time.sleep_ms(5)
print('R5_STRESS_PASS')
"""+loop,
 'oom':head+"x = [0] * 100000\n"+loop,
 'error':head+"raise ValueError('R5-test')\n"+loop}
proc=subprocess.Popen(['node','server.mjs','--allow-local-firmware-upload'],cwd=sim,env=dict(os.environ,HOST='127.0.0.1',PORT='4201'),stdout=subprocess.DEVNULL)
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch()
  p=b.new_page()
  p.on('pageerror',lambda e:print(str(e)[:140]))
  p.goto('http://127.0.0.1:4201/')
  p.locator('#simulator-notice button').click(timeout=5000)
  p.wait_for_timeout(1500)
  p.wait_for_selector('#firmware-upload:enabled',timeout=10000)
  p.locator('#inspector-toggle').click()
  p.locator('[data-debug-tab=uart]').click()
  summary=[]
  for name,src in cases.items():
   target=test_image(name,src)
   for n in range(20 if name=='boot' else 1):
    p.locator('#uart-clear').click()
    p.locator('#firmware-file').set_input_files(target)
    token={'stress':'R5_STRESS_PASS','oom':'err=1','error':'err=2'}.get(name,'R5 frames=1 ')
    try:p.wait_for_function("token=>document.querySelector('#uart-output').textContent.includes(token)",arg=token,timeout=150000 if name=='stress' else 24000)
    finally:
     logs=p.locator('#uart-output').text_content()
     (out/(name+str(n)+'.txt')).write_text(logs,encoding='utf8')
     print(name,n,logs[-160:])
    assert 'Guru Meditation' not in logs and logs.count('R5 MicroPython heap')==1
    summary.append(dict(test=name,n=n,lines=[l for l in logs.splitlines() if 'R5 ' in l]))
    (out/'results.json').write_text(json.dumps(summary,indent=2),encoding='utf8')
  b.close()
finally:
 proc.terminate()
 proc.wait()
