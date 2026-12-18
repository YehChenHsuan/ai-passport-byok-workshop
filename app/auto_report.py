from pathlib import Path
import json,zipfile,hashlib,shutil,re
d=Path('../Passport-R6-Auto-Test')
titles={0:'番茄鐘 · 自動畫風',1:'夜航燈塔 · 自動畫風',2:'林間小獸照顧 · 自動畫風',4:'番茄鐘 · 手繪水彩改版'}
notes={
0:'深藍底、青色圓環和分離的秒數選項。可用上／下選秒、確認開始或暫停、長按回首頁。中央秒數偏小，標題列也顯示預設時間，兩個數字的用途需要辨識。',
1:'深藍夜景、月亮、三條直向道路、分數條和金框。能選路、答題、結算及返回。首頁說明貼近左邊，下方在回饋時仍提示「作答」，容易讓人誤解下一步。畫風和番茄鐘同樣偏深藍。',
2:'深綠森林、共用圖庫插畫和雙狀態條。上鍵餵食、下鍵休息、確認檢查、長按可到首頁。畫面辨識度高，但首頁沒有量化滿格需求，檢查未完成時缺少具體缺什麼的提示。',
4:'米紙、紫色選中標記、橄欖色葉形與深棕文字。比原版明亮，仍沿用圓環與進度條。首次改版及重試先遇到 ZIP 匯入資產錯誤。修正工坊後，將 DeepSeek 回覆中多傳給 label 的字級參數移除，再打包驗證。完整模擬看到 15 秒倒數結束、重開與長按返回。最長一段試跑曾抽樣到約 3.6 KiB VM 剩餘空間。模組比對只有 ui.py 改變。'}
h='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>R6 自動畫風實測</title><style>body{background:#101925;color:#e7eef4;font:16px/1.6 system-ui;max-width:1060px;margin:auto;padding:16px}section{display:flex;gap:12px;overflow:auto}figure{margin:0;flex:0 0 240px}img{width:240px}h2{color:#90e0cd}a{color:#90e0cd}</style><h1>R6 自動畫風實測</h1><p>前三款需求未指定畫風。各圖來自完整韌體模擬，依按鍵流程排列。硬體驗收保留。</p>'
for i,title in titles.items():
 p=d/str(i)
 a=(p/'game.aipu').read_bytes()
 assert hashlib.sha256(a[32:]).digest()==a[:32] and a[32:]==(p/'game.bin').read_bytes()[0x200000:]
 uart=(p/'functional/uart.txt').read_text(encoding='utf8')
 assert 'R5 longMs=500' in uart and not re.search('Traceback|OverflowError|err=[1-9]',uart)
 with zipfile.ZipFile(p/'game.zip') as z:
  files=json.loads(z.read('modules.json'))
  if i==0:baseline=files
  if i==4:assert [key for key in baseline if files[key]!=baseline[key]]==['ui.py']
 h+=f'<h2>{title}</h2><p>{notes[i]}</p><p><a href="{i}/brief.txt">測試需求</a> · <a href="{i}/reply0.txt">DeepSeek 原始回覆</a> · <a href="{i}/functional/uart.txt">UART 診斷</a></p><section>'
 for f in sorted((p/'functional').glob('board*.png'),key=lambda p:int(p.stem[5:])):
  h+=f'<figure><img src="{i}/functional/{f.name}" alt="步驟 {f.stem[5:]}"><figcaption>步驟 {f.stem[5:]}</figcaption></figure>'
 h+='</section>'
 if (p/'completion/uart.txt').exists():
  h+='<p>完成與重開檢查</p><section>'
  for f in sorted((p/'completion').glob('board*.png'),key=lambda p:int(p.stem[5:])):
   h+=f'<figure><img src="{i}/completion/{f.name}" alt="完成檢查 {f.stem[5:]}"><figcaption>完成檢查 {f.stem[5:]}</figcaption></figure>'
  h+='</section>'
(d/'review.html').write_text(h,encoding='utf8')
shutil.make_archive(str(d/'PWA-static'),'zip','dist')
for f in d.rglob('*.txt'):
 assert not re.search(rb'sk-[A-Za-z0-9]{20}',f.read_bytes())
shutil.make_archive('../Passport-R6-Auto-Test','zip',d)
assert zipfile.ZipFile('../Passport-R6-Auto-Test.zip').testzip() is None
