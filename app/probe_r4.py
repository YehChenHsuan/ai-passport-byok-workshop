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
src=Path('src/lib/workspace.ts').read_text(encoding='utf8')
reef=Path('src/lib/reef.ts').read_text(encoding='utf8')
parts=re.findall(chr(96)+'([^'+chr(96)+']+)'+chr(96),src)
state,ui=re.findall(chr(96)+'([^'+chr(96)+']+)'+chr(96),reef)
base=parts[6].replace('${legacyTextPlacement}',parts[5])
code='\n'.join([base,state,ui,parts[2],parts[3]])
with sync_playwright() as pw:
 b=pw.chromium.launch()
 p=b.new_page()
 p.goto('http://127.0.0.1:'+str(http.server_port))
 def probe(c):
  return p.evaluate("""([code,url])=>new Promise(resolve=>{
    const w=new Worker(url,{type:'module'});
    let count=0;
    w.onmessage=({data})=>{if(data.image)count++;if(data.error||data.passed){w.terminate();resolve([count,data.error||'OK',data.startup,data.peak])}};
    w.postMessage({code,root:location.origin+'/pocket.wasm',test:true,saved:{},font:new Uint8Array()});
  })""",[c,'/assets/'+next(Path('dist/assets').glob('sim.worker*.js')).name])

 assert probe(code)[1]=='OK'
 stress=probe(code.replace('sleep_ms(40)','sleep_ms(10)'))
 assert stress[1]=='OK',stress
 print('stress',stress)
 bad=code.replace('    present()',"""    screen.text(60,180,'first',0xffffff,1)
    screen.text(62,181,'second',0xffffff,1)
    present()""")
 assert '文字重疊' in probe(bad)[1]
 bad=code.replace('    present()',"""    screen.text(230,180,'test',0xffffff,1)
    present()""")
 assert '文字越界' in probe(bad)[1]
 print('Screen, collision and overflow tests passed')
 b.close()
