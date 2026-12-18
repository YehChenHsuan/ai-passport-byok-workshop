"""Replay one stored reply offline, or test the in-app reef example (index 4)."""
import json,hashlib,base64
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import sys
idx=int(sys.argv[1])
out=Path('../Passport-R5')
out.mkdir(exist_ok=True)
out=out/str(idx)
out.mkdir(exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()

key="fake-replay-key"
brief="做一個繁體中文的海底尋寶小遊戲，給第一次使用掌機的人。標題有可愛像素潛水艇、海草、魚和泡泡，深藍海洋漸層搭配金黃寶箱。確認開始，上下切換三個寶箱，確認開箱。共三回合，每回合一個有寶石，事前用星光提示正確寶箱，選對加十分、選錯零分。開箱顯示答對或答錯與分數，確認下一回合。結算顯示總分，確認重玩，長按確認回首頁。每個畫面都要有清楚簡短按鍵提示，避免文字重疊。"
(out/'brief.txt').write_text(brief,encoding='utf8')
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
 p.set_default_timeout(9000)
 responses=[]
 payload={} if idx==4 else json.loads((Path('../R3-live/reply'+str(idx)+'.txt')).read_text(encoding='utf8'))
 def replay(route):
  if responses:
   print(route.request.post_data_json['messages'][-1]['content'].__str__()[:480])
   route.fulfill(status=400,json={'error':{'message':'end'}})
   return
  responses.append(1)
  route.fulfill(json={'choices':[{'message':{'content':json.dumps(payload)}}]},headers={'access-control-allow-origin':'*'})
 p.route('**/chat/completions',replay)
 p.on('requestfailed',lambda r:print('failed',r.failure))
 p.goto('http://127.0.0.1:'+str(http.server_port))
 if idx==4:p.get_by_text('建立珊瑚灣尋寶',exact=False).click()
 else:
  p.get_by_text('設定 Key').first.click()
  p.locator('input[placeholder*="API Key"]').fill(key)
  p.get_by_text('儲存設定').click()
  p.locator('textarea').first.fill(brief)
  p.get_by_text('生成本機 .bin',exact=True).first.click()
 for _ in range(240):
  p.wait_for_timeout(1000)
  if p.get_by_text('模組與還原點').count():break
  if p.get_by_text('生成本機 .bin',exact=True).count():break
 if not p.get_by_text('模組與還原點').count():
  print(p.locator('body').inner_text().replace(key,'***')[-750:]);b.close();exit(1)
 def download(label,name):
  with p.expect_download() as dl:p.get_by_text(label,exact=True).first.click()
  dl.value.save_as(out/name)
  return (out/name).read_bytes()
 download('.bin','game.bin')
 download('ZIP','game.zip')
 p.get_by_text('Wi-Fi 更新（實驗版）').click()
 download('下載更新包 .aipu','game.aipu')
 p.get_by_text('模擬',exact=True).first.click()
 p.wait_for_function("()=>document.querySelector('canvas')?.toDataURL().length>5000")
 keys=p.locator('.hw-key')
 assert len(responses)==(0 if idx==4 else 1)
 print('ready')
 for i,k in enumerate('xouoodooooooh'):
  if k=='h':keys.nth(1).click(delay=850)
  elif k!='x':keys.nth('uod'.index(k)).tap()
  p.wait_for_timeout(360)
  (out/f'{i:02}.png').write_bytes(base64.b64decode(p.locator('canvas').first.evaluate('c=>c.toDataURL().split(",")[1]')))
 body=(out/'game.aipu').read_bytes()
 assert hashlib.sha256(body[32:]).digest()==body[:32]
 assert body[32:]==(out/'game.bin').read_bytes()[0x200000:]
 assert (out/'game.bin').read_bytes().startswith(Path('public/bins/wifi-base.bin').read_bytes())
 print('AIPB and R5 base verified',len(body))
 b.close()
