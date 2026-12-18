"""Replay one stored reply offline, or test the in-app reef example (index 4)."""
import json,hashlib,base64
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import sys
idx=int(sys.argv[1])
out=Path('../Passport-R6')
out.mkdir(exist_ok=True)
out=out/str(idx)
out.mkdir(exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()

key="fake-replay-key"
brief=(out/'brief.txt').read_text(encoding='utf8')
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
 p.set_default_timeout(9000)
 responses=[]
 payload=json.loads((out/'reply0.txt').read_text(encoding='utf8'))
 if idx==0:
  ui=payload['files']['ui.py']
  ui=ui.replace('screen.circle(120, 160, r, 0xFFFFFF)','screen.round_rect(50,60,140,152,6,0xffffff)').replace('screen.circle(120, 160, r + 4, 0xE54532)','screen.round_rect(48,58,144,156,8,0xe54532)').replace('20, 200, 200, 40','20, 212, 200, 40').replace('34, 208','34, 216').replace('34, 226','34, 233')
  payload['files']['ui.py']=ui
 if idx in (1,2):
  opts=[('clay',0x302144,0xffefd8,'水豚呼吸','str(cycles)+" 輪"', "'上快 下慢 確認切換'","{'inhale':'吸氣','exhale':'吐氣','paused':'暫停'}.get(phase,'準備')"),('trail',0xffedcb,0x482417,'浮世山徑','fmt_dist(distance)',"'上減 下歸零 確認加'","'里程記錄'")][idx-1]
  asset,bg,ink,title,value,controls,phase=opts
  payload['files']={'state.py':payload['files']['state.py'],'ui.py':f'''def draw():
    screen.fill_rect(0,0,240,320,{bg})
    caption(18,'{title}',{ink},2)
    gallery_art('{asset}',54,64)
    if scene=='title':
        caption(226,'確認開始',{ink})
    else:
        caption(226,{value},{ink},2)
        caption(44,{phase},{ink})
        caption(262,{controls},{ink})
    caption(293,'長按確認返回',{ink})
    present()
'''}
  state=payload['files']['state.py']
  if idx==1:
   state=state.replace('last_tick, pulse, hint, save_dirty','last_tick, pulse, hint, save_dirty, speed_idx').replace("audio.play_sfx('woodfish')","audio.play_sfx('click')").replace("audio.melody([['C5', 90], ['E5', 90], ['G5', 140]])","audio.play_sfx('coin')")
   payload['files']['ui.py']=payload['files']['ui.py'].replace("else '準備'","else '暫停'").replace("        caption(262","        screen.fill_rect(40,251,160*breath//100,4,0xffd2ac) if breath else None\n        caption(262")
  if idx==2:state=state.replace("scene = 'pause'","scene = 'title'").replace("audio.play_sfx('woodfish')","audio.play_sfx('click')")
  payload['files']['state.py']=state
  payload['sprites']=[]
 def replay(route):
  if responses:
   print(route.request.post_data_json['messages'][-1]['content'].__str__()[:1300])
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
 for i,k in enumerate('xoudoodoouoooh'):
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
