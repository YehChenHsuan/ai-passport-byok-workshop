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
brief="只回傳 files.ui.py 完整內容。要重畫雨滴修表所的青蛙。把四張 12×12 點陣，放在 IDLE、REPAIR、WIN、LOSE 四個變數，每個是字串列表。輪廓用 k 深墨，雙凸眼、寬臉、肚子與前後腳都相連，不要漂浮零件。綠色雙色陰影、白眼黑瞳。待機坐著；修理身體側傾、長扳手伸出；成功雙手朝上、畫兩顆大金星；失敗縮身低頭，畫紅叉與斜斷齒輪。必須使用 screen.sprite_map(x,y,IDLE,PAL,6) 等，其中第3參數一定要是對應狀態的字串列表變數，PAL 的值一律 0xRRGGBB 整數，點表示透明。保留三條軌道，但遊戲青蛙至少 48 像素寬，另畫齒輪位置與裂縫。結果畫面在 72 到 218 之間只放大角色、圖示和道具，文字放頂底。使用 scene、status_msg、level、score、frog_pos、target_pos 既有變數。頁尾只留一行按鍵。米紙底、墨色輪廓、苔綠角色。不可用素材或 gallery_art。present()。"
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
 p.locator('input[accept=".zip"]').set_input_files(str((out.parent/'1'/'game.zip').resolve()))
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
   if obj.get('choices'):(out/('reply'+str(responses.index(r))+'.txt')).write_text(obj['choices'][0]['message']['content'].replace(key,'***'),encoding='utf8')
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
