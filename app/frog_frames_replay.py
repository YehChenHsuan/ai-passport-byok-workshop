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
key='local-replay-placeholder'
brief="只改 ui.py，為雨滴修表所原創一隻可辨識的像素青蛙修理師。禁止圖庫、外圖、gallery_art；使用 screen.sprite_map，手寫 24×24 字元矩陣，每列等寬，透明點，8色內，深色輪廓、苔綠亮面與暗綠陰影、白色凸眼、淺腹、腳掌。四畫格或共用身體再畫不同手勢。待機明顯青蛙輪廓，修理時戴護目鏡且用扳手朝裂縫，成功時雙手上舉和金色星星並畫齒輪接合，失敗時下垂手、歪齒輪和裂痕，不能只換文字和顏色。獨立回饋畫面以 status_msg 判定成功或失敗。顯示大角色，文字標題集中在頂部，分數和提示集中在底部，中間 y=65 至 235 全是圖像，保留字距安全。遊玩三水平軌道，各自畫對位標記，青蛙可放左上角單獨舞台，選中的齒輪仍隨位置移動。只在既有素材欄回傳空陣列。維持 state.py、按鍵、三回合、計分和返回。使用 present()。"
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
 import re
 raw=json.loads((out.parent/'3'/'reply0.txt').read_text(encoding='utf8'))
 ui=raw['files']['ui.py']
 poses=iter(['FROG_IDLE','FROG_REPAIR','FROG_WIN','FROG_LOSE','FROG_IDLE'])
 ui=ui.replace("'.': 'transparent',","")
 ui=re.sub(r"'#([0-9a-fA-F]{6})'",r"0x\1",ui)
 ui=re.sub(r', 16, FROG_PALETTE, ([135])\)',lambda m:', '+next(poses)+', FROG_PALETTE, '+('2' if m[1]=='1' else m[1])+')',ui)
 raw['files']={'ui.py':ui}
 raw['title']='雨滴修表所 · 青蛙點陣版'
 raw['sprites']=[]
 payload=json.dumps(raw,ensure_ascii=False)
 (out/'adjusted-reply.json').write_text(payload,encoding='utf8')
 p.route('**/chat/completions',lambda route:route.fulfill(status=200,json={'choices':[{'message':{'content':payload}}]},headers={'access-control-allow-origin':'*'}))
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
