from pathlib import Path
import json, re, shutil, hashlib, zipfile, base64
d=Path('../Passport-HUD')
assert len(json.loads((d/'matrix.json').read_text()))==30
html='''<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>掌機畫面實測</title><style>body{background:#101924;color:#e6edf5;font:16px/1.65 system-ui;margin:auto;max-width:1080px;padding:16px}h2{color:#79e6ce}section{display:flex;overflow:auto;gap:14px;scroll-snap-type:x mandatory}figure{margin:0;scroll-snap-align:start}img{width:240px}figcaption{color:#a4bccc}a{color:#ffe185}</style><h1>掌機畫面實測 · R5 HUD</h1>完整韌體模擬截圖，可左右滑動。標籤為送出的按鍵，請對照畫面判讀。<p>DeepSeek 新生成五款作品，前三款共用操作流程，另有手動計次與養成。深海與電路原始版本在開機時整數溢位，改用小整數亂數公式後重測。烘焙首次啟動成功。另列五款內建作品。模擬器按鍵時長無法推算實機手感。</p>'''
for i,name in zip(range(10),['深海聲納','暖紅烘焙小店','霓虹電路','山徑步數','小苗養成','星光快拍','心算挑戰','森林夥伴','天空閃避','城市計次']):
 p=d/str(i)
 log=(p/'uart.txt').read_text(encoding='utf8')
 assert 'R5 longMs=500' in log and not re.search('OverflowError|Traceback|Guru Meditation|err=[1-9]',log),i
 body=(p/'game.aipu').read_bytes()
 assert hashlib.sha256(body[32:]).digest()==body[:32] and body[32:]==(p/'game.bin').read_bytes()[0x200000:]
 html+='<h2>'+('DeepSeek' if i<5 else '內建')+' · '+name+'</h2><section>'
 for j,key in enumerate(('開機 確認 確認 確認 上 下 確認 上 下 確認 確認 上 下 長按確認' if i in (3,4) else '開機 確認 上 下 確認 確認 下 確認 確認 上 確認 確認 確認 長按確認').split()):
  img=base64.b64encode((p/f'board{j}.png').read_bytes()).decode()
  html+=f'<figure><img src="data:image/png;base64,{img}"><figcaption>{j:02} · {key}</figcaption></figure>'
 html+='</section>'
(d/'review.html').write_text(html,encoding='utf8')
shutil.make_archive(str(d/'PWA-static'),'zip','dist')
for p in d.rglob('*.txt'):
 assert not re.search(rb'sk-[A-Za-z0-9]{20}',p.read_bytes())
shutil.make_archive('../Passport-HUD','zip',d)
assert zipfile.ZipFile('../Passport-HUD.zip').testzip() is None
print('verified')
