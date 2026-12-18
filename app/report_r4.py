"""Run from app/ after both browser suites. Do not publish unverified images."""
from pathlib import Path
from PIL import Image,ImageChops
import shutil,zipfile,hashlib,base64,re
root=Path('../Passport-R4')
def pixels(file):
    with Image.open(file) as image:
        assert image.size==(240,320)
        return image.convert("RGB").crop((15,18,224,302))
def diff(a,b):
    d=ImageChops.difference(pixels(a),pixels(b))
    values=d.get_flattened_data() if hasattr(d,'get_flattened_data') else d.getdata()
    return sum(max(p)>8 for p in values)/(d.width*d.height)
def data(file):
    return 'data:image/png;base64,'+base64.b64encode(file.read_bytes()).decode()
def line(file,text):
    return f'<figure><img alt="{text}" src="{data(file)}"><figcaption>{text}</figcaption></figure>'
rows=''
base=Path('dist/bins/wifi-base.bin').read_bytes()
assert b'R4 MicroPython heap' in base
for idx in range(5):
    folder=root/str(idx)
    binary=(folder/'game.bin').read_bytes()
    update=(folder/'game.aipu').read_bytes()
    assert binary.startswith(base) and binary[0x200000:]==update[32:] and hashlib.sha256(update[32:]).digest()==update[:32]
    log=(folder/'uart.txt').read_text(encoding='utf8')
    assert log.count('R4 MicroPython heap')==1 and not re.search('Traceback|panic.ed|Guru Meditation|MemoryError',log)
    pool=int(re.search('R4 MicroPython heap ([0-9]+)',log)[1])
    change=diff(folder/'board0.png',folder/'board12.png')
    assert change<0.04
    assert diff(folder/'board0.png',folder/'board1.png')>0.1
    values=[diff(folder/f'{k:02}.png',folder/f'board{k}.png') for k in (0,1,3,6,9,10,12)]
    if idx<4:assert max(values)<0.03,(idx,values)
    tag=f'歷史回覆 {idx+1}' if idx<4 else '人工範例'
    mismatch=f'{max(values):.2%}' if idx<4 else '隨機題位，不評比'
    print(tag,pool,mismatch,round(change,4))
    rows+=f'<tr><td>{tag}</td><td>{len(update):,} B</td><td>{pool//1024} KiB</td><td>{mismatch}</td></tr>'
html="""<!doctype html><html lang=zh-Hant><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>R4 韌體驗收</title><style>body{margin:auto;padding:4vw 5vw 8vw;max-width:980px;background:#081931;color:#e6f5ff;font:17px/1.8 system-ui}h1,h2,strong{color:#65e6dd;line-height:1.4}h2{margin-top:2em}small,figcaption{color:#b6d2e6}section{display:flex;flex-wrap:wrap;gap:20px;justify-content:space-between}figure{width:240px;margin:0 auto}img{display:block;border-radius:22px;width:100%;margin-bottom:8px}table{border-collapse:collapse;width:100%;font-size:clamp(12px,2vw,16px)}td,th{padding:8px 3px;text-align:left;border-bottom:1px solid #28516a}a{color:#ffda80}button{font:inherit;background:#173354;color:white;border:0;padding:6px 14px;border-radius:12px;margin:4px}button[aria-pressed=true]{background:#5ee0cd;color:#071732}</style>
<small>AI PASSPORT　／　R4　／　工程驗收</small>
<h1>從快速預覽到完整韌體</h1>
<p>R3 在完整韌體模擬中於 PocketPy 配置物件池時反覆重啟。R4 裝置端改用 MicroPython embed。四份同一需求的 DeepSeek 歷史回覆與一份人工範例都能開機、選箱、計分、重玩及返回。未重用臨時金鑰，無新模型呼叫。未實測實體掌機。</p>
<h2>比較同一個遊戲進度</h2>
<p>點選進度，比較第一份模型回覆的兩種執行方式，以及人工設計的視覺範例。人工範例的寶箱位置依時間改變。</p>"""
stages=[(0,'首頁'),(1,'遊戲'),(3,'開箱'),(9,'結算'),(10,'重玩'),(12,'長按回首頁')]
for k,t in stages:html+=f'<button onclick="stage({k})" aria-pressed="{str(k==0).lower()}" data-k="{k}">{t}</button>'
for k,t in stages:
    html+=f'<section id="s{k}" style="margin-top:18px;display:{"flex" if not k else "none"}">'+line(root/f'0/{k:02}.png','快速預覽 · PocketPy')+line(root/f'0/board{k}.png','完整韌體 · MicroPython')+line(root/f'4/board{k}.png','人工範例 · 完整韌體')+'</section>'
html+="""<script>function stage(k){document.querySelectorAll('section').forEach(s=>s.style.display=s.id==='s'+k?'flex':'none');document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.k==k))}</script>
<h2>五份映像驗收</h2>
<table><tr><th>作品</th><th>更新包</th><th>VM 配置</th><th>七幀最大差異</th></tr>"""+rows+"""</table>
<p>以相同操作順序比較編號 0、1、3、6、9、10、12 的 240 × 320 截圖。略去邊緣，擷取 x=15–223、y=18–301，任一 RGB 通道差值大於 8 即計入。動畫相位與取樣時間不同，這是場景近似度檢查，不能保證像素完全一致。VM 配置是分給 MicroPython 的堆容量，並非剩餘記憶體。</p>
<h2>能用到哪裡</h2>
<p>原始回覆經本機規則清理匯入、處理畫面邊界和重疊、補強標準狀態機的返回與最高分。四份皆為同一題的歷史輸出，分開從新專案重播，無法估算新需求首次生成成功率。原畫面仍未解釋星光規則，手工範例提供了較好的操作提示，並不代表模型已能自行達成此美術水準。</p>
<p>Chromium 觸控預覽長按 850 ms。完整韌體模擬受執行速度影響，按住 1.8 秒有時判為短按，改為 4.5 秒後通過。實體按鍵閾值仍是 500 ms。Wi-Fi 續傳與損壞拒收使用模擬服務，未驗證真機熱點、音訊、耗電或實體刷寫。</p>
<p><a href="https://github.com/FoloToy/ai-passport">原廠硬體與 BSP</a>　<a href="https://github.com/FoloToy/FoloToy-Passport-Simulator">完整韌體模擬器</a>　<a href="https://github.com/micropython/micropython/tree/v1.25.0/ports/embed">MicroPython embed</a></p></html>"""
(root/'review.html').write_text(html,encoding='utf8')
shutil.copyfile('../docs/R4.md',root/'README.md')
shutil.make_archive(str(root/'PWA-static'),'zip','dist')
licenses=root/'licenses'
licenses.mkdir(exist_ok=True)
for f in Path('dist').glob('*LICENSE*'):shutil.copyfile(f,licenses/f.name)
with zipfile.ZipFile(root/'tests.zip','w',zipfile.ZIP_DEFLATED) as z:
    for name in ('board_r4.py','probe_r4.py','replay_r4.py','report_r4.py','smoke.py','portal_test.py','verify.mjs'):
        z.write(name,'app/'+name)
    for i in range(4):
        file=Path(f'../R3-live/reply{i}.txt')
        assert not re.search(rb'sk-[a-zA-Z0-9]{20,}',file.read_bytes())
        z.write(file,'R3-live/'+file.name)
files=sorted(f for f in root.rglob('*') if f.is_file() and f.name!='SHA256.txt')
(root/'SHA256.txt').write_text(''.join(hashlib.sha256(f.read_bytes()).hexdigest()+'  '+f.relative_to(root).as_posix()+chr(10) for f in files))
archive=shutil.make_archive('../Passport-R4','zip',root)
for path in [archive,*root.rglob('*.zip')]:
    with zipfile.ZipFile(path) as z:assert z.testzip() is None
print(len(files),Path(archive).stat().st_size)
