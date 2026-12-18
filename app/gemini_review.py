from pathlib import Path
import json,hashlib,zipfile,re,shutil,sys
d=Path('../Passport-Gemini-Validation')
for name in ['MeowClock','FlowerCount']:
 shutil.copy(Path('D:/Folotoy')/name/'screenshots.png',d/f'{name}.png')
document='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Gemini 掌機美術實測</title><style>body{margin:auto;padding:16px;max-width:1080px;background:#101927;color:#edf1fa;font:16px/1.6 system-ui}h2{color:#a4dfce}section{display:flex;gap:12px;overflow:auto}figure{margin:0;flex:0 0 240px}figure img{width:240px}.strip{width:100%}a{color:#ffcf86}</style><h1>Gemini 3.5 Flash Lite 掌機美術實測</h1><p>兩款作品都由 Gemini 實際生成，使用本機圖庫的 44×48 插畫。部分初稿未達驗收，保留在其他編號。硬體驗收留待後續。</p>'
for i,title,ids in [(3,'卡皮巴拉療癒呼吸','clay'),(int(sys.argv[1]),'森林動物照顧診所','forest')]:
 p=d/str(i)
 a=(p/'game.aipu').read_bytes()
 assert a[:32]==hashlib.sha256(a[32:]).digest() and a[32:]==(p/'game.bin').read_bytes()[0x200000:]
 log=(p/'functional/uart.txt').read_text(encoding='utf8')
 assert not re.search('Traceback|OverflowError|err=[1-9]',log) and 'R5 longMs=500' in log
 with zipfile.ZipFile(p/'game.zip') as z:
  code=json.loads(z.read('modules.json'))['ui.py']
  assert ("gallery_art("" + ids + """) in code or ("gallery_art('" + ids + "'") in code
 document+=f'<h2>{title}</h2><a href="{i}/brief.txt">送出需求</a> · <a href="{i}/reply0.txt">模型回覆</a> · <a href="{i}/functional/uart.txt">UART</a><section>'
 for n in sorted((p/'functional').glob('board*.png'),key=lambda x:int(x.stem[5:])):
  document+=f'<figure><img src="{i}/functional/{n.name}"><figcaption>步驟 {n.stem[5:]}</figcaption></figure>'
 document+='</section>'
document+='<h2>Claude Code 既有作品畫面</h2><p>喵喵時鐘的角色、鐘面與題目圖示有一致像素比例，鐘針和側邊圖示直接回應操作。豆豆插花讓花數和完成星星直接跟操作一起變化。Gemini 兩款也能呈現可辨識插畫，但插圖大體保持靜態，動態主要由數字、選框與回饋文字表達。</p><p>喵喵時鐘</p><img class="strip" src="MeowClock.png"><p>豆豆插花</p><img class="strip" src="FlowerCount.png">'
(d/'review.html').write_text(document,encoding='utf8')
shutil.make_archive(str(d/'PWA-static'),'zip','dist')
for f in d.rglob('*.txt'):
 assert not re.search(rb'AQ\.[0-9A-Za-z_-]{25,}',f.read_bytes())
shutil.make_archive('../Passport-Gemini-Validation','zip',d)
assert zipfile.ZipFile('../Passport-Gemini-Validation.zip').testzip() is None
