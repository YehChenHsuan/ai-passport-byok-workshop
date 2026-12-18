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
brief="整段重新設計 ui.py，保留其他所有模組。必須回傳 files 且只包含 ui.py，禁止 edits。第一行定義 FROG_PALETTE，下一段定義 FROG_IDLE、FROG_REPAIR、FROG_WIN、FROG_LOSE 四個 16 行 × 16 列的字元矩陣，每行字元數一致。用 screen.sprite_map 在首頁、修理頁、成功頁和失敗頁分別畫出四個點陣角色，放大 3–5 倍。沒有 sprite_map 視為失敗。角色有同一個深色剪影、凸起的雙眼、淺腹、趾掌和腮紅。待機坐著，修理側身拿扳手，成功舉起雙手與星星，失敗垂頭靠歪齒輪。禁止沿用原本一顆圓的青蛙，不用素材圖庫。場景 title 指首頁，play 畫三條軌道用 frog_pos 顯示玩家、target_pos 顯示裂縫，result 根據 status_msg 是否包含成功選擇勝敗圖，clear 顯示總分。只使用現有變數。畫風暖米紙、墨青、青蛙苔綠和銅色。底部一行短提示，中央圖畫 y=66~230。最後 present()。不要 NVS 或 import。"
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
