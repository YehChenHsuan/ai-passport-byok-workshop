"""Build two test releases through the actual PWA running on localhost."""
import json,hashlib
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import sys
idx=int(sys.argv[1])
out=Path('../Passport-Original-Art-Test')/str(idx)
out.mkdir(exist_ok=True,parents=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()
import getpass,time,re
key=getpass.getpass("key: ")
brief="做原創掌機遊戲《雨滴修表所》。不使用圖庫、插圖素材或 gallery_art，所有圖像以程式自行繪製。美術像復古日本文具，米色紙、墨青線、朱紅印章。用一隻小雨蛙當修理師，首頁與遊戲都用圓形和色塊畫出牠，答對時抬手或睜眼。玩法：每關有三個裂縫高度之一，用上、下把銅齒輪對準裂縫，確認修理，顯示成功或失敗，再確認進下一關，三關結算並可重玩。位置用線和形狀提示，玩家必須看圖才知道答案。正確時齒輪有視覺回饋。長按確認回首頁。繁體中文，操作提示只用底部一組，文字不超過十二中文字。只回傳 state.py 和 ui.py。update(event) 支援 up/down/ok/back，沿用 main.py 與 input_handler.py。不要 NVS、額外 import、隨機或計時壓力。"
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
 p.add_init_script('localStorage.setItem("ai_passport_byok_config_v1", JSON.stringify({provider:"gemini",baseUrl:"https://generativelanguage.googleapis.com/v1beta/openai",model:"gemini-3.5-flash-lite",rememberKey:false}))')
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
