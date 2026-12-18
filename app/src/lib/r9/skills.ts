// R9 按需載入技能庫（每個技能精簡於 ~450 tokens 內，核心規範置於最前方）
export interface R9SkillMeta {
  name: string;
  summary: string;
  content: string;
}

const SKILLS: R9SkillMeta[] = [
  {
    name: 'art-direction',
    summary: '240×320 構圖比例、色盤紀律、安全邊距與零重疊規範',
    content: `【核心規則】
1. 先選定 1 個主視覺背景色（深色夜空 0x0b1222 或暖紙淺底）+ 1 個主強調色 + 1 個警示色，禁止雜亂彩虹色。
2. 必須使用 screen.gradient_v(0, 0, 240, 242, top, bottom) 建立景深，並搭配幾何地形/星點裝飾，禁止大面積單色空白。
3. 嚴格分層防裁切：左右留 >=6px；標題 y<=28、主舞台內容最底限於 y<=224（禁止在 y=225..245 放任何文字，避免被底欄切半！）；5x5 網格限 y=40..195；底欄色塊固定 y=246..320，提示放 y=258/288。
4. 選中狀態同時給「高對比底框 + 輪廓/箭頭符號」，不能只靠微弱變色；圓角標題框高度須 >= 字高 + 12px（scale=2 框高至少 44px），文字後方若有太陽/光暈等亮色裝飾，須先畫深色卡片襯托，嚴禁亮字壓亮底。`,
  },
  {
    name: 'sprite-craft',
    summary: '使用 make_sprite 剪影/DSL 繪製 >=36px 明暗立體主角',
    content: `【核心規則】
1. 嚴禁用單一純色矩形或 Emoji 當主角！請優先呼叫 make_sprite（支援 silhouette 剪影或 dsl 幾何指令）產出鎖定色盤、自動外框與高光陰影的精靈圖。
2. 主角渲染 scale 建議 >= 2（16x16 * 2 = 32px 或 24x24 * 2 = 48px），確保主舞台焦點明確。
3. 角色至少具備「主色 + 高光(H) + 陰影(S) + 深色外框(O)」，且移動或觸發事件時搭配表情/位置微動畫（如 bobbing 呼吸起伏）。`,
  },
  {
    name: 'gameplay-diversity',
    summary: '4 種非選單核心玩法循環（即時閃避/節奏快拍/空間探索/動態工具）',
    content: `【核心規則】
嚴禁把所有遊戲都做成「選單→選項目→看結果文字」！依題意從以下 4 種核心循環擇一實作：
1. 即時動作閃避：物件隨時間移動/掉落，UP/DOWN 即時閃避或跳躍，即時碰撞偵測、無敵閃爍與連擊倍數。
2. 節奏快拍判定：游標/音符隨 ticks_ms() 滑動，在判定區按下 CONFIRM 給 PERFECT/GOOD/MISS 與音效回饋。
3. 網格空間探索：2D 地圖格子移動、障礙物/鑰匙/寶箱狀態機，每步觸發視野或道具變化。
4. 動態儀表工具：圓形/進度條視覺化數值（如番茄鐘、節拍器），支援多模式切換與即時數值調整。`,
  },
  {
    name: 'hud-and-keys',
    summary: 'UP/DOWN/CONFIRM 短按與 500ms 長按狀態機及底部提示規範',
    content: `【核心規則】
1. 四態完整狀態機：title（標題與玩法說明）→ play（核心互動）→ pause（暫停選單）→ result（結算分數、最高分與重玩/回首頁）。
2. 三鍵無死鍵：每個 scene 都必須處理 UP、DOWN、CONFIRM 短按；長按 CONFIRM（keys.long_pressed(keys.CONFIRM)）統一作為暫停或返回首頁。
3. 每個畫面底部（y=264、y=290）必須用 safe_text 清楚寫出「當前畫面」的三鍵操作提示；切換至 result/pause 時必須先清屏或重繪底部 (0,242,240,78)，嚴禁疊字！
4. 離散事件（得分、碰撞、切換、過關）必呼叫 audio.play_sfx(...)，靜態頁面不可每幀發聲。`,
  },
  {
    name: 'micropython-budget',
    summary: 'ESP32-C3 MicroPython 1.25 與 PocketPy WASM 共用子集及每幀預算',
    content: `【核心規則】
1. 只用全域已注入的 screen, keys, nvs, audio, time 與 passport_ui（safe_text, present, label, menu, sparkle, meter）；禁止任何 import、檔案讀寫、while 迴圈（while 只存在於 main.py）、set、大整數或遞迴。
2. 每幀硬性上限：screen 繪圖 <= 160 次（建議 <= 80 次）、sprite_map <= 32 次、audio <= 16 次，主迴圈結尾必須呼叫 present() 與 time.sleep_ms(40)。
3. UTF-8 總碼長 <= 32 KiB；物件與陣列預先配置並重用，避免每幀大量配置造成 ESP32-C3 Heap 碎片化。
4. NVS 僅在分數刷新或結算時寫入（含版本與簡易校驗碼），禁止在 draw() 寫入 NVS；update() 內所有會賦值的模組變數務必列入 global。`,
  },
];

export function listSkillSummaries(): Array<{ name: string; summary: string }> {
  return SKILLS.map(({ name, summary }) => ({ name, summary }));
}

export function getSkill(name: string): R9SkillMeta | undefined {
  return SKILLS.find((s) => s.name === name);
}
