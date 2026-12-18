from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright
import json,hashlib
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page(viewport={'width':390,'height':844},has_touch=True)
 p.set_default_timeout(6000)
 p.on('pageerror',lambda e:print(str(e)[:500]))
 p.on('console',lambda m:print(m.text[:300]) if m.type=='error' else None)
 calls=[]
 phases=[]
 def model(route):
  request=route.request.post_data_json
  system=request['messages'][0]['content']
  if '本次角色' in system:
   review='只審查實質缺陷' in system
   if review:
    import base64,struct
    png=base64.b64decode(request['messages'][1]['content'][1]['image_url']['url'].split(',')[1])
    assert struct.unpack('>II',png[16:24])==(720,320)
    assert request['messages'][1]['content'][1]['image_url']['url'].startswith('data:image/png')
   phases.append('review' if review else 'plan')
   route.fulfill(json={'choices':[{'message':{'content':'PASS' if review else '三鍵與中文'}}]},headers={'access-control-allow-origin':'*'})
   return
  if calls: assert 'missing' in route.request.post_data
  calls.append(1)
  files={'ui.py':"def draw():\n    screen.clear(0x123456)\n    label(8,8,'測試')\n    screen.flush()"}
  if len(calls)==1:files={'state.py':"def update(event):\n    pass",'ui.py':"def draw():\n    missing()"}
  route.fulfill(json={'choices':[{'message':{'content':json.dumps(dict(title='試玩',files=files))}}]},headers={'access-control-allow-origin':'*'})
 p.route('**/chat/completions',model)
 p.goto('http://127.0.0.1:'+str(server.server_port))
 p.get_by_text('設定 Key').first.click()
 p.locator('input[placeholder*="API Key"]').fill('mock-12345678')
 p.get_by_text('儲存設定').click()
 p.locator('textarea').first.fill('展示')
 p.get_by_text('進階開發與費用估算').click()
 p.get_by_label('加開規劃與審查',exact=False).check()
 p.get_by_label('將試跑首幀',exact=False).check()
 p.get_by_text('生成本機 .bin').first.click()
 try:p.get_by_text('模組與還原點').first.wait_for(timeout=18000)
 except Exception:
  print(len(calls),p.locator('body').inner_text()[-850:])
  raise
 assert len(calls)==2 and phases==['plan','review']
 p.get_by_text('教室批次匯出').click()
 p.locator('input[name^="pick-"]').first.check()
 p.get_by_placeholder('班級或裝置編號').fill('A1')
 with p.expect_download() as batch:p.get_by_text('匯出教室更新包').click()
 import zipfile
 with zipfile.ZipFile(batch.value.path()) as z:
  item=next(f for f in z.namelist() if f.endswith('.aipu'))
  assert 'A1' in item
  classroom=z.read(item)
 p.get_by_text('Wi-Fi 更新（實驗版）').click()
 def download(label):
  with p.expect_download() as dl:p.get_by_text(label,exact=True).first.click()
  return dl.value.path().read_bytes()
 initial=download('首次 USB 安裝 .bin')
 payload=download('下載更新包 .aipu')
 assert classroom==payload
 report=dict(sha256='0'*64,accepted=1,elapsedMs=15020,firstBootMs=250,frames=231,maxGapMs=172,minHeap=18700,minLargestBlock=9200,audioDrops=3,gcRuns=27,gcMaxUs=601,vmMinFree=31200,fault=0,extra="untrusted")
 def upload_report():
  p.locator('input[accept=".json"]').first.set_input_files(dict(name='health.json',mimeType='application/json',buffer=json.dumps(report).encode()))
 upload_report()
 p.get_by_text('診斷與目前作品版本不符',exact=False).first.wait_for()
 report['sha256']=payload[:32].hex()
 upload_report()
 p.wait_for_function("()=>document.querySelector('textarea').value.includes('audioDrops=3')")
 assert 'gcRuns=27' in p.locator('textarea').first.input_value()
 assert 'untrusted' not in p.locator('textarea').first.input_value()
 print('Three frames, report hash mismatch, import and whitelist passed')
 assert initial[0x200000:]==payload[32:] and hashlib.sha256(payload[32:]).digest()==payload[:32]
 assert b'Passport-%02X' in initial[:0x200000]
 print('plan, repair, frame review, Wi-Fi image and SHA-256 passed')
 p.get_by_text('模組與還原點').first.click()
 p.get_by_text('state.py',exact=True).wait_for()
 p.once('dialog',lambda dlg:dlg.accept('checkpoint'))
 p.get_by_text('命名',exact=True).click()
 p.get_by_text('checkpoint',exact=False).first.wait_for()
 p.evaluate('()=>navigator.serviceWorker.ready.then(()=>true)')
 p.context.set_offline(True)
 p.reload()
 p.get_by_text('模組與還原點').first.click()
 p.get_by_text('ui.py',exact=True).click()
 p.get_by_label('ui.py',exact=True).fill("def draw():\n    screen.clear(0xff0000)\n    screen.flush()")
 p.get_by_text('本機驗證並儲存 ui.py',exact=True).click()
 try:p.get_by_text('本機編輯已驗證並儲存').wait_for(timeout=8000)
 except Exception:
  print(p.locator('body').inner_text()[-1150:]);raise
 assert p.get_by_text('還原',exact=True).count()==2
 p.locator('div').filter(has_text='checkpoint').filter(has=p.get_by_text('還原',exact=True)).last.get_by_text('還原',exact=True).first.click()
 p.get_by_text('已還原 checkpoint').wait_for()
 p.get_by_text('模擬',exact=True).first.click()
 p.wait_for_function("()=>document.querySelector('canvas')?.getContext('2d').getImageData(120,160,1,1).data[0]===16",timeout=12000)
 assert p.evaluate("document.querySelector('canvas').getContext('2d').getImageData(0,0,1,1).data[0]")==0
 print('offline reload, edit, snapshot, restore and RGB565 canvas passed')
 b.close()
