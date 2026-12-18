from pathlib import Path
from PIL import Image
import json,html,shutil,zipfile,hashlib,re
d=Path('../Passport-R6')
styles=Path('../Passport-HUD/styles')
data=json.loads(Path('src/lib/passportGallery.json').read_text(encoding='utf8'))
html_page='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>R6 美術驗證</title><style>body{max-width:1020px;margin:auto;padding:16px;background:#111925;color:#edf3fa;font:16px system-ui}section{display:flex;overflow:auto;gap:14px}figure{margin:0;min-width:210px}img{height:255px}a{color:#93e3d2}figcaption,p{margin:8px 0;line-height:1.6}</style><h1>R6 美術驗證</h1><p>由左至右為概念圖局部、20 色掌機素材與完整韌體遊戲畫面。概念對照聚焦插圖色塊與輪廓。按鍵狀態與 HUD 由作品重新繪製。</p>'
assets=d/'gallery'
assets.mkdir(exist_ok=True)
mapping=[(1,0,0),(1,0,1),(1,1,1),(2,0,0),(2,0,1),(3,0,0),(3,1,0),(3,0,1)]
for (key,title,palette,rows),(board,col,row) in zip(data,mapping):
 im=Image.open(styles/f'{board}.png')
 w,h=im.size;x=col*w//2;y=row*h//2
 im.crop((x+10,y+h//12,x+w//2-10,y+h//2-h//13)).save(assets/f'{key}-concept.png')
 sprite=Image.new('RGB',(44,48))
 sprite.putdata([tuple(palette[c].to_bytes(3,'big')) for row in rows for c in row])
 sprite.resize((132,144),Image.Resampling.NEAREST).save(assets/f'{key}.png')
 (assets/f'{key}.json').write_text(json.dumps(dict(name=key+'.spr',width=44,height=48,palette={c:f'#{v:06x}' for c,v in palette.items()},pixelRows=rows)),encoding='utf8')
for i,(key,title) in enumerate([('rail','海岸鐵道計次'),('clay','水豚呼吸'),('trail','浮世山徑')]):
 p=d/str(i)
 a=(p/'game.aipu').read_bytes()
 assert a[:32]==hashlib.sha256(a[32:]).digest() and a[32:]==(p/'game.bin').read_bytes()[0x200000:]
 uart=(p/'uart.txt').read_text(encoding='utf8')
 assert 'R5 longMs=500' in uart and not re.search('Traceback|OverflowError|err=[1-9]',uart),i
 sprite=Image.open(assets/f'{key}.png').convert('RGB')
 shot=Image.open(p/'board1.png').convert('RGB').crop((54,64,186,208))
 hits=sum(max(abs(a-b) for a,b in zip(v,w))<=8 for v,w in zip(sprite.getdata(),shot.getdata()))
 ratio=100*hits/(132*144)
 print(key,round(ratio,1))
 html_page+=f'<h2>{title}</h2><p>素材區 RGB 三通道差值都在 8 內的像素占 {ratio:.1f}%。此比例比較縮色素材與韌體輸出，概念圖的風格還原請看並排畫面。</p><section>'
 for file,label in [(f'gallery/{key}-concept.png','概念圖裁切'),(f'gallery/{key}.png','縮色素材'),(f'{i}/board1.png','開始'),(f'{i}/board3.png','確認操作'),(f'{i}/board5.png','向下'),(f'{i}/board13.png','長按返回')]:
  html_page+=f'<figure><img alt="{label}" src="{file}"><figcaption>{label}</figcaption></figure>'
 html_page+='</section>'
html_page+='<h2>掌機圖庫</h2><section>'+''.join(f'<figure><img src="gallery/{key}.png" alt="{title}"><figcaption><a href="gallery/{key}.json">{title} · JSON</a></figcaption></figure>' for key,title,*_ in data)+'</section>'
(d/'review.html').write_text(html_page,encoding='utf8')
shutil.make_archive(str(d/'PWA-static'),'zip','dist')
for f in d.rglob('*.txt'):
 assert not re.search(rb'sk-[a-zA-Z0-9]{20}',f.read_bytes()),f
shutil.make_archive('../Passport-R6','zip',d)
assert zipfile.ZipFile('../Passport-R6.zip').testzip() is None
