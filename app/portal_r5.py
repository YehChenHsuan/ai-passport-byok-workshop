from playwright.sync_api import sync_playwright
import hashlib, struct
from pathlib import Path
portal=Path('../firmware-base/portal.html').read_text(encoding='utf8')
body=Path('../Passport-R5/4/game.aipu').read_bytes()[32:]
# Add a real AIPB asset, exercising multiple erase blocks.
n=struct.unpack_from('<H',body,6)[0]
i=8
for _ in range(n):i+=6+struct.unpack_from('<H',body,i)[0]
body=body[:6]+struct.pack('<H',n+1)+body[8:i]+struct.pack('<H',5)+b'a.spr'+struct.pack('<I',196608)+body[i:]+bytes(196608)
digest=hashlib.sha256(body).digest()
state=dict(device='Passport-ABC123',battery=90,hash=digest.hex(),offset=0)
received=bytearray()
offsets=[]
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page(viewport={'width':375,'height':812})
 p.set_default_timeout(5000)
 def route(r):
  url=r.request.url
  if url.endswith('/status'):return r.fulfill(json=state)
  if url.endswith('/install'):
   raw=r.request.post_data_buffer
   assert r.request.headers['x-passport']==state['device']
   size,offset=struct.unpack_from('<II',raw,32)
   assert raw[:32]==digest and size==len(body) and offset==len(received)
   offsets.append(offset)
   if len(offsets)==2:return r.abort()
   received.extend(raw[40:])
   state['offset']=len(received)
   if len(received)==size:
    if hashlib.sha256(received).digest()!=digest:return r.fulfill(status=400)
    return r.fulfill(body='ok')
   return r.fulfill(body='next')
  r.fulfill(content_type='text/html',body=portal)
 p.route('**/*',route)
 def choose(buf):
  p.locator('input').set_input_files(dict(name='test.aipu',mimeType='application/octet-stream',buffer=buf))
  p.locator('button').click()
 p.goto('http://192.168.4.1/')
 choose(b'bad')
 p.get_by_text('請選擇有效',exact=False).wait_for()
 choose(digest+body)
 p.get_by_text('確認連線後可重試',exact=False).wait_for()
 p.reload()
 choose(digest+body)
 p.get_by_text('已校驗',exact=False).wait_for()
 assert offsets[:3]==[0,65536,65536] and received==body
 received.clear();state['offset']=0;p.reload()
 choose(digest+body[:-1]+b'x')
 p.get_by_text('寫入或校驗失敗',exact=False).wait_for()
 state['device']='Passport-OTHER'
 choose(digest+body)
 p.get_by_text('裝置已變更',exact=False).wait_for()
 print('Portal resume, corrupted payload and wrong device passed',offsets)
 b.close()
