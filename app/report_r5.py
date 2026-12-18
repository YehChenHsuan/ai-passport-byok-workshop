from pathlib import Path
import json,base64,hashlib,zipfile
from playwright.sync_api import sync_playwright
root=Path('../Passport-R5')
cases=[]
titles=['DeepSeek 重播 '+str(i+1) for i in range(4)]+['珊瑚灣','星光快拍','心算挑戰','森林夥伴','天空閃避','城市計次']
for i,title in enumerate(titles):
    p=root/str(i)
    fw=(p/'game.bin').read_bytes()
    pkg=(p/'game.aipu').read_bytes()
    assert pkg[:32]==hashlib.sha256(pkg[32:]).digest() and fw[0x200000:]==pkg[32:],i
    assert b'R5 MicroPython heap' in fw and b'R5 longMs=500' in (p/'uart.txt').read_bytes(),i
    assert zipfile.ZipFile(p/'game.zip').testzip() is None
    steps={0:'首頁',1:'遊戲',3:'開箱',6:'第二輪',9:'結算',10:'重玩',12:'長按'} if i<5 else dict(enumerate(['首頁','開始','上鍵','下鍵','確認','長按']))
    def img(name):
        return 'data:image/png;base64,'+base64.b64encode((p/name).read_bytes()).decode()
    cases.append(dict(title=f'{i} · {title}',info='同題歷史輸出，按操作階段對照。' if i<4 else '內建範例，兩邊獨立運行，動態畫面可能不同步。',frames={j:[s,img(f'{j:02}.png'),img(f'board{j}.png')] for j,s in steps.items()}))
out=root/'review.html'
out.write_text(Path('report_r5.html').read_text(encoding='utf8').replace('DATA_HERE',json.dumps(cases)),encoding='utf8')
with sync_playwright() as pw:
    b=pw.chromium.launch()
    page=b.new_page(viewport=dict(width=390,height=844))
    page.goto(out.resolve().as_uri())
    seq=1
    page.wait_for_selector('#stats[data-epoch="1"]')
    for i,item in enumerate(cases):
        page.select_option('#pick',str(i))
        seq+=1
        for btn in page.locator('#steps button').all():
            btn.click()
            seq+=1
            page.wait_for_selector(f'#stats[data-epoch="{seq}"]',timeout=3000)
        print(i,page.locator('#stats').inner_text().splitlines()[:2])
        assert page.evaluate('document.documentElement.scrollWidth<=390')
    b.close()
