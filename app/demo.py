"""Build two test releases through the actual PWA running on localhost."""
import json,hashlib
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
out=Path('../Passport-R3')
out.mkdir(exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()
state="""score = 0
cursor = 0
def update(event):
    global cursor, score
    if event == 'up':
        cursor = (cursor + 2) % 3
    elif event == 'down':
        cursor = (cursor + 1) % 3
    elif event == 'ok':
        score = score + 1
        audio.play_sfx('coin')
    elif event == 'back':
        cursor = 0
        score = 0"""
ui="""def draw():
    screen.gradient_v(0, 0, 240, 320, 0x0d1730, 0x203958)
    screen.text(24, 22, 'PASSPORT   /   V1', 0x6ef3dd, 1)
    screen.text(24, 52, '三鍵測試', 0xffff, 2)
    screen.fill_round_rect(20, 108, 200, 80, 12, 0x101c34)
    for i in range(3):
        x = 60 + 60*i
        c = 0x6ef3dd if cursor == i else 0x344566
        screen.circle(x, 148, 20, c)
        screen.text(x-4, 140, str(i+1), 0 if i == cursor else 0xffff, 1)
    screen.text(24, 208, '計次  ' + str(score), 0xffda68, 1)
    label(24, 248, '上下移動  確認加分')
    label(24, 274, '長按確認歸零')
    screen.flush()"""
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
 p.set_default_timeout(15000)
 requests=[]
 def model(route):

  requests.append(1)
  payload={'title':'Passport','files':{'state.py':state,'ui.py':ui}}
  if len(requests)==2:
   payload={'title':'Passport','edits':[{'file':'ui.py','before':'V1','after':'V2'},{'file':'ui.py','before':'0x0d1730','after':'0x4b1856'}]}
  route.fulfill(json={'choices':[{'message':{'content':json.dumps(payload)}}]},headers={'access-control-allow-origin':'*'})
 p.route('**/chat/completions',model)
 p.goto('http://127.0.0.1:'+str(http.server_port))
 p.get_by_text('設定 Key').first.click()
 p.locator('input[placeholder*="API Key"]').fill('mock-12345678')
 p.get_by_text('儲存設定').click()
 def download(label,name):
  with p.expect_download() as dl:p.get_by_text(label,exact=True).first.click()
  dl.value.save_as(out/name)
  return (out/name).read_bytes()
 for i in (1,2):
  p.locator('textarea').first.fill('三鍵測試' if i==1 else '紫色 V2')
  p.get_by_text('生成本機 .bin' if i==1 else '依據回饋修改並重打包',exact=True).first.click()
  try:
   p.get_by_text('依據回饋修改並重打包',exact=True).wait_for()
   p.get_by_text('完成！已生成',exact=False).first.wait_for()
  except Exception:
   print(p.locator('body').inner_text()[-900:]);raise
  assert len(requests)==i
  if not p.get_by_text('首次 USB 安裝 .bin',exact=True).is_visible():p.get_by_text('Wi-Fi 更新（實驗版）').click()
  if i==1:
   first=download('首次 USB 安裝 .bin','Passport-WiFi-V1.bin')
   assert b'Passport-%02X' in first and b'   V1' in first[0x200000:]
  else:
   update=download('下載更新包 .aipu','Passport-V2.aipu')
   assert b'   V2' in update and hashlib.sha256(update[32:]).digest()==update[:32]
   assert download('.bin','Passport-USB-V2.bin')[0x200000:]==update[32:]
   download('ZIP','Passport-V2.zip')
 p.get_by_text('模擬',exact=True).first.click()
 p.wait_for_function("()=>document.querySelector('canvas')?.getContext('2d').getImageData(40,20,1,1).data[0]>0")
 p.locator('canvas').first.screenshot(path=str(out/'preview.png'))
 def frame():
  return p.locator('canvas').evaluate('c=>c.toDataURL()')
 keys=p.locator('.hw-key')
 baseline=frame()
 def changed(old):
  p.wait_for_function("old=>document.querySelector('canvas').toDataURL()!==old",arg=old,timeout=3500)
 keys.nth(2).tap()
 changed(baseline)
 p.wait_for_timeout(140)
 moved=frame()
 keys.nth(1).tap()
 changed(moved)
 keys.nth(1).click(delay=650)
 p.wait_for_function("old=>document.querySelector('canvas').toDataURL()===old",arg=baseline,timeout=3500)
 print('V1/V2, touch move, confirm and long-press reset passed')
 b.close()
