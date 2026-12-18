"""Exercise the built WASM worker with long runs and deliberate layout errors."""
import json,hashlib
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import sys

class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
http=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Handler(*a,directory='dist'))
Thread(target=http.serve_forever,daemon=True).start()

import re
cases=json.loads(Path('../wasm/build/matrix.json').read_text(encoding='utf8'))
results=[]
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page()
 p.goto('http://127.0.0.1:'+str(http.server_port))
 def probe(c):
  return p.evaluate("""([code,url])=>new Promise(resolve=>{
    const w=new Worker(url,{type:'module'});
    let count=0;
    w.onmessage=({data})=>{if(data.image)count++;if(data.error||data.passed){w.terminate();resolve([data.frames||count,data.error||'OK',data.startup,data.peak,data.maxDraws,data.maxTones,data.held])}};
    w.postMessage({code,root:location.origin+'/pocket.wasm',test:true,saved:{},font:new Uint8Array()});
  })""",[c,'/assets/'+next(Path('dist/assets').glob('sim.worker*.js')).name])

 for item in cases:
  code=item.pop('code')
  result=probe(code)
  print(item,result)
  assert result[1]=='OK' and result[6] and result[4]>0,result
  i=item['i']
  actions=["update('ok')","cursor=answer()\n        update('ok')","cursor=need()\n        update('ok')","cursor=(lane()+1)%3\n        start=time.ticks_ms()-duration-5\n        update('')","update('ok')"][i]
  rounds="goal" if i==4 else "3"
  run="""
# The CPU-only loop never presents frames. Mute audio only here;
# the independent 401-frame test runs the unmodified application.
_real_cue=cue
def cue(x):
    pass
for cycle in range(100):
    update('ok')
    assert scene=='play'
    for j in range("""+rounds+"""):
        """+actions+"""
        if scene=='feedback':
            update('ok')
    assert scene=='result'
    """+("assert score==30" if i in [1,2,3] else "assert score==goal" if i==4 else "assert 0<=score<=30")+"""
    update('back')
    assert scene=='title'
cue=_real_cue
main()
"""
  replay=probe(code.rsplit('main()',1)[0]+run)
  assert replay[1]=='OK',replay
  results.append(dict(**item,frames=result[0],peak=result[3],maxDraws=result[4],maxTones=result[5],cycles=100))
 Path('../Passport-HUD/matrix.json').write_text(json.dumps(results,indent=1))
 print('all',len(results))
 b.close()

