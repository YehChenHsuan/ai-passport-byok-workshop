"""Build two test releases through the actual PWA running on localhost."""
import json,hashlib
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import sys
idx=int(sys.argv[1])
out=Path('../Passport-HUD')/str(idx)
out.mkdir(exist_ok=True,parents=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()
import getpass,time,re
key=getpass.getpass("key: ")
brief=['深海聲納，選擇三個不同深度的魚群找出亮起的目標，青色水波刻度、魚群剪影，頂部深度儀、底部聲納指令。','烘焙小店，依客人要求從三款甜點中挑選，畫蛋糕和草莓，暖紅奶油色，頂部訂單紙條、底部木桌提示。','霓虹電路，選擇三路中通電的路線，畫電路和閃電，紫黑螢光，頂部電量格、底部霓虹鍵位。'][idx]+'繁體中文。確認開始，上下循環選擇，確認送出，有明確選中標記。每回合答案不同，答對加十分，顯示對錯後確認下一題，第三題後確認看總分，確認重玩，長按確認返回首頁。避免倒數。精簡程式。'
(out/'brief.txt').write_text(brief,encoding='utf8')
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
 p.set_default_timeout(9000)
 responses=[]
 def track(r):
  if 'chat/completions' in r.url:
   responses.append(r)
   print('HTTP',r.status,flush=True)
 p.on('response',track)
 p.on('requestfailed',lambda r:print('failed',r.failure))
 p.goto('http://127.0.0.1:'+str(http.server_port))
 p.get_by_text('設定 Key').first.click()
 p.locator('input[placeholder*="API Key"]').fill(key)
 p.get_by_text('儲存設定').click()
 p.locator('textarea').first.fill(brief)
 p.get_by_text('生成本機 .bin',exact=True).first.click()
 for _ in range(240):
  p.wait_for_timeout(1000)
  if p.get_by_text('模組與還原點').count():break
  if p.get_by_text('生成本機 .bin',exact=True).count():break
 for r in responses:
  try:
   obj=r.json()
   print(str(obj.get('usage',obj.get('error')))[:330].replace(key,'***'))
   if obj.get('choices'):(out/('reply'+str(responses.index(r))+'.txt')).write_text(obj['choices'][0]['message']['content'].replace(key,'***'),encoding='utf8')
  except:pass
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
 print('ready')
 for i,k in enumerate('xoudoodoouoooh'):
  if k=='h':keys.nth(1).click(delay=850)
  elif k!='x':keys.nth('uod'.index(k)).tap()
  p.wait_for_timeout(360)
  p.locator('canvas').first.screenshot(path=str(out/f'{i:02}.png'))
 b.close()
