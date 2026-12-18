"""Build two test releases through the actual PWA running on localhost."""
import json,hashlib
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import sys
idx=int(sys.argv[1])
out=Path('../Passport-R6-Auto-Test')/str(idx+1)
out.mkdir(exist_ok=True,parents=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()
import getpass,time,re
key='local-replay-placeholder'
brief="只修改 ui.py。改成手繪水彩植物圖鑑風：暖米紙底、深棕字、紫色花瓣、橄欖葉，剩餘秒數依然是主視覺。將深藍圓環改為葉片進度，按鍵提示採紙面註記，保持安全邊距。原本按鍵、倒數、秒數選項、暫停和返回全部保留。不能修改其他模組。sprites 必須為空陣列，不使用 gallery_art、SVG 或任何圖片素材。以 fill_rect、line、circle 和既有文字函式畫葉片與紙面。"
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
 data=json.loads((out/'reply0.txt').read_text(encoding='utf8'))
 import re
 def fix(text):
  return re.sub(r"(label\([^\n]*), (?:1|2)\)$",r"\1)",text,flags=re.M)
 if 'files' in data:
  data['files']['ui.py']=fix(data['files']['ui.py'])
 else:
  for edit in data['edits']:edit['after']=fix(edit['after'])
 payload=json.dumps(data,ensure_ascii=False)
 p.route('**/chat/completions',lambda route:route.fulfill(status=200,json={'choices':[{'message':{'content':payload}}]},headers={'access-control-allow-origin':'*'}))
 p.goto('http://127.0.0.1:'+str(http.server_port))
 p.get_by_text('設定 Key').first.click()
 p.locator('input[placeholder*="API Key"]').fill(key)
 p.locator('input[accept=".zip"]').set_input_files(str((out.parent/'0'/'game.zip').resolve()))
 p.get_by_text('已成功匯入專案',exact=False).wait_for()
 p.get_by_text('儲存設定').click()
 p.get_by_text('繼續微調',exact=True).first.click()
 p.locator('textarea').first.fill(brief)
 p.get_by_text('依據回饋修改並重打包',exact=True).first.click()
 for _ in range(240):
  p.wait_for_timeout(1000)
  if p.get_by_text('完成！已生成',exact=False).count():break
  if p.get_by_text('依據回饋修改並重打包',exact=True).count():break
 for r in responses:
  try:
   obj=r.json()
   print(str(obj.get('usage',obj.get('error')))[:330].replace(key,'***'))
   pass
  except:pass
 if not p.get_by_text('完成！已生成',exact=False).count():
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
