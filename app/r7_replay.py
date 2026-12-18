"""Build two test releases through the actual PWA running on localhost."""
import json,hashlib
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import sys
idx=int(sys.argv[1])
out=Path('../Passport-R7')/str(idx)
out.mkdir(exist_ok=True,parents=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()
import getpass,time,re
key='r7-local-replay'
brief="R7 青蛙四格與齒輪試玩"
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
   try:
    content=r.json()['choices'][0]['message']['content']
    print('art response received')
   except Exception as error: print(type(error).__name__)

 p.on('response',track)
 p.on('requestfailed',lambda r:print('failed',r.failure))
 p.add_init_script('localStorage.setItem("ai_passport_byok_config_v1", JSON.stringify({provider:"gemini",baseUrl:"https://generativelanguage.googleapis.com/v1beta/openai",model:"gemini-3.5-flash-lite",rememberKey:false}))')
 content=(out.parent/'1'/'art-response-1.txt').read_text(encoding='utf8')
 p.route('**/chat/completions',lambda route:route.fulfill(status=200,json={'choices':[{'message':{'content':content}}]},headers={'access-control-allow-origin':'*'}))
 p.goto('http://127.0.0.1:'+str(http.server_port))
 p.get_by_text('設定 Key').first.click()
 p.locator('input[placeholder*="API Key"]').fill(key)
 p.get_by_text('儲存設定').click()
 p.get_by_text('R7 雨滴修表所',exact=False).click()
 p.get_by_text('生成四格青蛙',exact=True).click()
 try:p.get_by_role('img',name='成功',exact=True).wait_for(timeout=35000)
 except Exception:
  print(p.locator('body').inner_text().replace(key,'***')[-850:])
  raise
 p.locator('figure').filter(has_text='成功').first.locator('..').screenshot(path=str(out/'art-preview.png'))
 p.get_by_text('使用這組角色並組裝遊戲',exact=True).click()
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
