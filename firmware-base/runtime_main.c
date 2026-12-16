// AI Passport 路線 1B 通用 Python 底座韌體 (ESP32-C3 + Official BSP + PocketPy v2.2.1)
// 讀取 @0x200000 "aipb" 分割區的 AIPB 資料包，執行 main.py 並渲染 font16.bin 繁體中文點陣字型
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "bsp_audio.h"
#include "bsp_button.h"
#include "bsp_display.h"
#include "bsp_i2c.h"
#include "bsp_pins.h"
#include "esp_lcd_panel_ops.h"
#include "esp_log.h"
#include "esp_partition.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "pocketpy.h"

static const char *TAG = "aipb_runtime";

#define LCD_W 240
#define LCD_H 320
#define SCREEN_RADIUS 30

// 240x320 Big-Endian RGB565 Framebuffer (153,600 bytes)
static uint16_t *s_fb = NULL;
static esp_lcd_panel_handle_t s_panel = NULL;

// 三鍵狀態（0=UP, 1=DOWN, 2=CONFIRM）
static volatile bool s_key_pressed[3] = {false, false, false};
static volatile bool s_key_long[3] = {false, false, false};
static volatile bool s_key_down[3] = {false, false, false};

// FNT1 繁體中文點陣字型索引結構
typedef struct __attribute__((packed)) {
    uint32_t codepoint;
    uint8_t bitmap[32]; // 16x16 1-bit MSB first
} fnt1_glyph_t;

static uint8_t *s_font_buf = NULL;
static uint32_t s_font_count = 0;
static fnt1_glyph_t *s_font_glyphs = NULL;

// 內建極簡 5x7 ASCII 備援字型（用於錯誤訊息與無字型時顯示）
static const uint8_t ASCII_5X7[][5] = {
    {0x00,0x00,0x00,0x00,0x00}, // ' '
    {0x00,0x00,0x5F,0x00,0x00}, // '!'
    {0x00,0x07,0x00,0x07,0x00}, // '"'
    {0x14,0x7F,0x14,0x7F,0x14}, // '#'
    {0x24,0x2A,0x7F,0x2A,0x12}, // '$'
    {0x23,0x13,0x08,0x64,0x62}, // '%'
    {0x36,0x49,0x55,0x22,0x50}, // '&'
    {0x00,0x05,0x03,0x00,0x00}, // '''
    {0x00,0x1C,0x22,0x41,0x00}, // '('
    {0x00,0x41,0x22,0x1C,0x00}, // ')'
    {0x14,0x08,0x3E,0x08,0x14}, // '*'
    {0x08,0x08,0x3E,0x08,0x08}, // '+'
    {0x00,0x50,0x30,0x00,0x00}, // ','
    {0x08,0x08,0x08,0x08,0x08}, // '-'
    {0x00,0x60,0x60,0x00,0x00}, // '.'
    {0x20,0x10,0x08,0x04,0x02}, // '/'
    {0x3E,0x51,0x49,0x45,0x3E}, // '0'
    {0x00,0x42,0x7F,0x40,0x00}, // '1'
    {0x42,0x61,0x51,0x49,0x46}, // '2'
    {0x21,0x41,0x45,0x4B,0x31}, // '3'
    {0x18,0x14,0x12,0x7F,0x10}, // '4'
    {0x27,0x45,0x45,0x45,0x39}, // '5'
    {0x3C,0x4A,0x49,0x49,0x30}, // '6'
    {0x01,0x71,0x09,0x05,0x03}, // '7'
    {0x36,0x49,0x49,0x49,0x36}, // '8'
    {0x06,0x49,0x49,0x29,0x1E}, // '9'
    {0x00,0x36,0x36,0x00,0x00}, // ':'
    {0x00,0x56,0x36,0x00,0x00}, // ';'
    {0x08,0x14,0x22,0x41,0x00}, // '<'
    {0x14,0x14,0x14,0x14,0x14}, // '='
    {0x00,0x41,0x22,0x14,0x08}, // '>'
    {0x02,0x01,0x51,0x09,0x06}, // '?'
    {0x32,0x49,0x79,0x41,0x3E}, // '@'
    {0x7E,0x11,0x11,0x11,0x7E}, // 'A'
    {0x7F,0x49,0x49,0x49,0x36}, // 'B'
    {0x3E,0x41,0x41,0x41,0x22}, // 'C'
    {0x7F,0x41,0x41,0x22,0x1C}, // 'D'
    {0x7F,0x49,0x49,0x49,0x41}, // 'E'
    {0x7F,0x09,0x09,0x09,0x01}, // 'F'
    {0x3E,0x41,0x49,0x49,0x7A}, // 'G'
    {0x7F,0x08,0x08,0x08,0x7F}, // 'H'
    {0x00,0x41,0x7F,0x41,0x00}, // 'I'
    {0x20,0x40,0x41,0x3F,0x01}, // 'J'
    {0x7F,0x08,0x14,0x22,0x41}, // 'K'
    {0x7F,0x40,0x40,0x40,0x40}, // 'L'
    {0x7F,0x02,0x0C,0x02,0x7F}, // 'M'
    {0x7F,0x04,0x08,0x10,0x7F}, // 'N'
    {0x3E,0x41,0x41,0x41,0x3E}, // 'O'
    {0x7F,0x09,0x09,0x09,0x06}, // 'P'
    {0x3E,0x41,0x51,0x21,0x5E}, // 'Q'
    {0x7F,0x09,0x19,0x29,0x46}, // 'R'
    {0x46,0x49,0x49,0x49,0x31}, // 'S'
    {0x01,0x01,0x7F,0x01,0x01}, // 'T'
    {0x3F,0x40,0x40,0x40,0x3F}, // 'U'
    {0x1F,0x20,0x40,0x20,0x1F}, // 'V'
    {0x3F,0x40,0x38,0x40,0x3F}, // 'W'
    {0x63,0x14,0x08,0x14,0x63}, // 'X'
    {0x07,0x08,0x70,0x08,0x07}, // 'Y'
    {0x61,0x51,0x49,0x45,0x43}, // 'Z'
    {0x00,0x7F,0x41,0x41,0x00}, // '['
    {0x02,0x04,0x08,0x10,0x20}, // '\'
    {0x00,0x41,0x41,0x7F,0x00}, // ']'
    {0x04,0x02,0x01,0x02,0x04}, // '^'
    {0x40,0x40,0x40,0x40,0x40}, // '_'
    {0x00,0x01,0x02,0x04,0x00}, // '`'
    {0x20,0x54,0x54,0x54,0x78}, // 'a'
    {0x7F,0x48,0x44,0x44,0x38}, // 'b'
    {0x38,0x44,0x44,0x44,0x20}, // 'c'
    {0x38,0x44,0x44,0x48,0x7F}, // 'd'
    {0x38,0x54,0x54,0x54,0x18}, // 'e'
    {0x08,0x7E,0x09,0x01,0x02}, // 'f'
    {0x0C,0x52,0x52,0x52,0x3E}, // 'g'
    {0x7F,0x08,0x04,0x04,0x78}, // 'h'
    {0x00,0x44,0x7D,0x40,0x00}, // 'i'
    {0x20,0x40,0x44,0x3D,0x00}, // 'j'
    {0x7F,0x10,0x28,0x44,0x00}, // 'k'
    {0x00,0x41,0x7F,0x40,0x00}, // 'l'
    {0x7C,0x04,0x18,0x04,0x78}, // 'm'
    {0x7C,0x08,0x04,0x04,0x78}, // 'n'
    {0x38,0x44,0x44,0x44,0x38}, // 'o'
    {0x7C,0x14,0x14,0x14,0x08}, // 'p'
    {0x08,0x14,0x14,0x18,0x7C}, // 'q'
    {0x7C,0x08,0x04,0x04,0x08}, // 'r'
    {0x48,0x54,0x54,0x54,0x20}, // 's'
    {0x04,0x3F,0x44,0x40,0x20}, // 't'
    {0x3C,0x40,0x40,0x20,0x7C}, // 'u'
    {0x1C,0x20,0x40,0x20,0x1C}, // 'v'
    {0x3C,0x40,0x30,0x40,0x3C}, // 'w'
    {0x44,0x28,0x10,0x28,0x44}, // 'x'
    {0x0C,0x50,0x50,0x50,0x3C}, // 'y'
    {0x44,0x64,0x54,0x4C,0x44}, // 'z'
    {0x00,0x08,0x36,0x41,0x00}, // '{'
    {0x00,0x00,0x7F,0x00,0x00}, // '|'
    {0x00,0x41,0x36,0x08,0x00}, // '}'
    {0x10,0x08,0x08,0x10,0x08}, // '~'
};

// ===== 顏色與基礎繪圖（自動支援 24-bit RGB888 與 16-bit RGB565）=====
static inline uint16_t to_be565(uint32_t c) {
    uint16_t rgb565;
    if (c > 0xFFFFu) {
        uint8_t r = (c >> 16) & 0xFF;
        uint8_t g = (c >> 8) & 0xFF;
        uint8_t b = c & 0xFF;
        rgb565 = (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
    } else {
        rgb565 = (uint16_t)c;
    }
    return __builtin_bswap16(rgb565);
}

static inline void rgb565_to_rgb888(uint32_t c, uint8_t *r, uint8_t *g, uint8_t *b) {
    if (c > 0xFFFFu) {
        *r = (c >> 16) & 0xFF;
        *g = (c >> 8) & 0xFF;
        *b = c & 0xFF;
    } else {
        *r = (uint8_t)(((c >> 11) & 0x1F) * 255 / 31);
        *g = (uint8_t)(((c >> 5) & 0x3F) * 255 / 63);
        *b = (uint8_t)((c & 0x1F) * 255 / 31);
    }
}

static inline void fb_put_px(int x, int y, uint16_t be_col) {
    if (x >= 0 && x < LCD_W && y >= 0 && y < LCD_H) {
        s_fb[y * LCD_W + x] = be_col;
    }
}

static void fb_fill_rect(int x, int y, int w, int h, uint16_t be_col) {
    if (w <= 0 || h <= 0) return;
    int x0 = x < 0 ? 0 : x;
    int y0 = y < 0 ? 0 : y;
    int x1 = (x + w) > LCD_W ? LCD_W : (x + w);
    int y1 = (y + h) > LCD_H ? LCD_H : (y + h);
    for (int yy = y0; yy < y1; yy++) {
        uint16_t *row = &s_fb[yy * LCD_W];
        for (int xx = x0; xx < x1; xx++) {
            row[xx] = be_col;
        }
    }
}

static void fb_clear(uint16_t be_col) {
    for (int i = 0; i < LCD_W * LCD_H; i++) {
        s_fb[i] = be_col;
    }
}

static void fb_line(int x0, int y0, int x1, int y1, uint16_t be_col) {
    int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    int dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    int err = dx + dy;
    for (;;) {
        fb_put_px(x0, y0, be_col);
        if (x0 == x1 && y0 == y1) break;
        int e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
    }
}

static void fb_circle(int cx, int cy, int r, uint16_t be_col) {
    if (r <= 0) return;
    for (int dy = -r; dy <= r; dy++) {
        int dx = (int)sqrtf((float)(r * r - dy * dy));
        fb_fill_rect(cx - dx, cy + dy, dx * 2 + 1, 1, be_col);
    }
}

static void fb_fill_round_rect(int x, int y, int w, int h, int r, uint16_t be_col) {
    if (w <= 0 || h <= 0) return;
    if (r <= 0) { fb_fill_rect(x, y, w, h, be_col); return; }
    if (r * 2 > w) r = w / 2;
    if (r * 2 > h) r = h / 2;
    fb_fill_rect(x + r, y, w - 2 * r, h, be_col);
    fb_fill_rect(x, y + r, r, h - 2 * r, be_col);
    fb_fill_rect(x + w - r, y + r, r, h - 2 * r, be_col);
    int r2 = r * r;
    for (int dy = 0; dy < r; dy++) {
        for (int dx = 0; dx < r; dx++) {
            if (dx * dx + dy * dy <= r2) {
                fb_put_px(x + r - 1 - dx, y + r - 1 - dy, be_col);
                fb_put_px(x + w - r + dx, y + r - 1 - dy, be_col);
                fb_put_px(x + r - 1 - dx, y + h - r + dy, be_col);
                fb_put_px(x + w - r + dx, y + h - r + dy, be_col);
            }
        }
    }
}

static void fb_round_rect(int x, int y, int w, int h, int r, uint16_t be_col) {
    if (w <= 2 || h <= 2) return;
    if (r * 2 > w) r = w / 2;
    if (r * 2 > h) r = h / 2;
    fb_fill_rect(x + r, y, w - 2 * r, 1, be_col);
    fb_fill_rect(x + r, y + h - 1, w - 2 * r, 1, be_col);
    fb_fill_rect(x, y + r, 1, h - 2 * r, be_col);
    fb_fill_rect(x + w - 1, y + r, 1, h - 2 * r, be_col);
    int cx0 = x + r, cy0 = y + r, cx1 = x + w - 1 - r, cy1 = y + h - 1 - r;
    int px = r, py = 0, err = 1 - r;
    while (px >= py) {
        fb_put_px(cx0 - px, cy0 - py, be_col); fb_put_px(cx0 - py, cy0 - px, be_col);
        fb_put_px(cx1 + px, cy0 - py, be_col); fb_put_px(cx1 + py, cy0 - px, be_col);
        fb_put_px(cx0 - px, cy1 + py, be_col); fb_put_px(cx0 - py, cy1 + px, be_col);
        fb_put_px(cx1 + px, cy1 + py, be_col); fb_put_px(cx1 + py, cy1 + px, be_col);
        py++;
        if (err < 0) err += 2 * py + 1;
        else { px--; err += 2 * (py - px + 1); }
    }
}

static const fnt1_glyph_t *find_fnt1_glyph(uint32_t cp) {
    if (!s_font_glyphs || s_font_count == 0) return NULL;
    int lo = 0, hi = (int)s_font_count - 1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        uint32_t mcp = s_font_glyphs[mid].codepoint;
        if (mcp == cp) return &s_font_glyphs[mid];
        if (mcp < cp) lo = mid + 1;
        else hi = mid - 1;
    }
    return NULL;
}

static void fb_draw_text(int x, int y, const char *utf8, uint16_t be_col, int scale) {
    if (!utf8) return;
    if (scale < 1) scale = 1;
    const uint8_t *p = (const uint8_t *)utf8;
    int cx = x;
    while (*p) {
        uint32_t cp = 0;
        if (*p < 0x80) {
            cp = *p++;
        } else if ((*p & 0xE0) == 0xC0 && p[1]) {
            cp = ((p[0] & 0x1F) << 6) | (p[1] & 0x3F);
            p += 2;
        } else if ((*p & 0xF0) == 0xE0 && p[1] && p[2]) {
            cp = ((p[0] & 0x0F) << 12) | ((p[1] & 0x3F) << 6) | (p[2] & 0x3F);
            p += 3;
        } else if ((*p & 0xF8) == 0xF0 && p[1] && p[2] && p[3]) {
            cp = ((p[0] & 0x07) << 18) | ((p[1] & 0x3F) << 12) | ((p[2] & 0x3F) << 6) | (p[3] & 0x3F);
            p += 4;
        } else {
            p++;
            continue;
        }

        const fnt1_glyph_t *g = find_fnt1_glyph(cp);
        if (g) {
            int s = scale;
            // FNT1 為 16x16 字模，scale=1 時繪 12~16px
            for (int row = 0; row < 16; row++) {
                uint16_t bits = ((uint16_t)g->bitmap[row * 2] << 8) | g->bitmap[row * 2 + 1];
                for (int col = 0; col < 16; col++) {
                    if (bits & (0x8000u >> col)) {
                        if (s == 1) fb_put_px(cx + col, y + row, be_col);
                        else fb_fill_rect(cx + col * s, y + row * s, s, s, be_col);
                    }
                }
            }
            cx += (cp < 0x80 ? 8 : 16) * s;
        } else if (cp >= 32 && cp <= 126) {
            const uint8_t *cols = ASCII_5X7[cp - 32];
            for (int col = 0; col < 5; col++) {
                uint8_t bits = cols[col];
                for (int row = 0; row < 7; row++) {
                    if (bits & (1 << row)) {
                        fb_fill_rect(cx + col * scale, y + row * scale, scale, scale, be_col);
                    }
                }
            }
            cx += 6 * scale;
        } else {
            // 缺字小方框
            fb_fill_rect(cx + 1, y + 2, 10 * scale, 10 * scale, be_col);
            cx += 14 * scale;
        }
    }
}

static void fb_flush(void) {
    if (!s_panel || !s_fb) return;
    // 套用 AI Passport 圓角螢幕遮罩（四角 30px 半徑設純黑）
    for (int dy = 0; dy < SCREEN_RADIUS; dy++) {
        int lim = SCREEN_RADIUS - (int)sqrtf((float)(SCREEN_RADIUS * SCREEN_RADIUS - (SCREEN_RADIUS - 1 - dy) * (SCREEN_RADIUS - 1 - dy)));
        for (int x = 0; x < lim; x++) {
            s_fb[dy * LCD_W + x] = 0;
            s_fb[dy * LCD_W + (LCD_W - 1 - x)] = 0;
            s_fb[(LCD_H - 1 - dy) * LCD_W + x] = 0;
            s_fb[(LCD_H - 1 - dy) * LCD_W + (LCD_W - 1 - x)] = 0;
        }
    }
    // bsp_display.c max_transfer_sz = 240*80*2，分 4 塊各 80 行推送
    for (int y = 0; y < LCD_H; y += 80) {
        esp_lcd_panel_draw_bitmap(s_panel, 0, y, LCD_W, y + 80, s_fb + y * LCD_W);
    }
}

// ===== 按鍵回調 =====
static void on_bsp_button(bsp_btn_t btn, bsp_btn_ev_t ev, void *user) {
    (void)user;
    if (btn < 0 || btn > 2) return;
    if (ev == BSP_BTN_PRESS) {
        s_key_down[btn] = true;
    } else if (ev == BSP_BTN_RELEASE) {
        s_key_down[btn] = false;
    } else if (ev == BSP_BTN_CLICK) {
        s_key_pressed[btn] = true;
    } else if (ev == BSP_BTN_LONG) {
        s_key_long[btn] = true;
    }
}

// ===== 非阻塞音訊合成任務 (ES8311) =====
typedef struct {
    float freq;
    int ms;
    float vol;
    int wave; // 0=sine, 1=square, 2=triangle
} audio_cmd_t;

static QueueHandle_t s_audio_q = NULL;
static bool s_audio_ready = false;

static void audio_worker_task(void *arg) {
    (void)arg;
    const int sr = 16000;
    int16_t buf[256];
    audio_cmd_t cmd;
    while (1) {
        if (xQueueReceive(s_audio_q, &cmd, portMAX_DELAY) == pdTRUE) {
            if (!s_audio_ready) continue;
            int total_samples = (sr * cmd.ms) / 1000;
            if (total_samples <= 0) continue;
            float phase = 0.0f;
            float inc = cmd.freq / (float)sr;
            int pos = 0;
            while (pos < total_samples) {
                int chunk = total_samples - pos;
                if (chunk > 256) chunk = 256;
                for (int i = 0; i < chunk; i++) {
                    float env = 1.0f - ((float)(pos + i) / (float)total_samples);
                    float s = 0.0f;
                    if (cmd.wave == 1) s = phase < 0.5f ? 1.0f : -1.0f;
                    else if (cmd.wave == 2) s = 4.0f * fabsf(phase - 0.5f) - 1.0f;
                    else s = sinf(2.0f * 3.1415926f * phase);
                    buf[i] = (int16_t)(s * env * cmd.vol * 18000.0f);
                    phase += inc;
                    if (phase >= 1.0f) phase -= 1.0f;
                }
                bsp_audio_write(buf, (size_t)chunk * sizeof(int16_t));
                pos += chunk;
            }
        }
    }
}

static void enqueue_tone(float freq, int ms, float vol, int wave) {
    if (!s_audio_q || !s_audio_ready) return;
    audio_cmd_t cmd = {.freq = freq, .ms = ms, .vol = vol, .wave = wave};
    xQueueSend(s_audio_q, &cmd, 0);
}

// ===== PocketPy C 綁定 =====
static bool py_num_to_int(py_Ref ref, int *out) {
    py_i64 iv;
    py_f64 fv;
    if (py_isint(ref)) { py_castint(ref, &iv); *out = (int)iv; return true; }
    if (py_isfloat(ref)) { py_castfloat(ref, &fv); *out = (int)fv; return true; }
    return false;
}

static uint32_t py_num_to_u32(py_Ref ref) {
    py_i64 iv;
    if (py_isint(ref)) { py_castint(ref, &iv); return (uint32_t)iv; }
    return 0xFFFFFFu;
}

static bool fn_screen_clear(int argc, py_StackRef argv) {
    uint32_t c = argc >= 1 ? py_num_to_u32(py_arg(0)) : 0;
    fb_clear(to_be565(c));
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_fill_rect(int argc, py_StackRef argv) {
    if (argc < 4) return TypeError("expected 4 or 5 args");
    int x = 0, y = 0, w = 0, h = 0;
    py_num_to_int(py_arg(0), &x);
    py_num_to_int(py_arg(1), &y);
    py_num_to_int(py_arg(2), &w);
    py_num_to_int(py_arg(3), &h);
    uint32_t c = argc >= 5 ? py_num_to_u32(py_arg(4)) : 0xFFFFu;
    fb_fill_rect(x, y, w, h, to_be565(c));
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_rect(int argc, py_StackRef argv) {
    if (argc < 4) return TypeError("expected 4 or 5 args");
    int x = 0, y = 0, w = 0, h = 0;
    py_num_to_int(py_arg(0), &x);
    py_num_to_int(py_arg(1), &y);
    py_num_to_int(py_arg(2), &w);
    py_num_to_int(py_arg(3), &h);
    uint16_t bc = to_be565(argc >= 5 ? py_num_to_u32(py_arg(4)) : 0xFFFFu);
    fb_fill_rect(x, y, w, 1, bc);
    fb_fill_rect(x, y + h - 1, w, 1, bc);
    fb_fill_rect(x, y, 1, h, bc);
    fb_fill_rect(x + w - 1, y, 1, h, bc);
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_gradient_v(int argc, py_StackRef argv) {
    if (argc < 6) return TypeError("expected 6 args");
    int x = 0, y = 0, w = 0, h = 0;
    py_num_to_int(py_arg(0), &x);
    py_num_to_int(py_arg(1), &y);
    py_num_to_int(py_arg(2), &w);
    py_num_to_int(py_arg(3), &h);
    uint32_t c1 = py_num_to_u32(py_arg(4));
    uint32_t c2 = py_num_to_u32(py_arg(5));
    uint8_t r1, g1, b1, r2, g2, b2;
    rgb565_to_rgb888(c1, &r1, &g1, &b1);
    rgb565_to_rgb888(c2, &r2, &g2, &b2);
    for (int row = 0; row < h; row++) {
        float t = h > 1 ? (float)row / (float)(h - 1) : 0.0f;
        uint8_t r = (uint8_t)(r1 + (r2 - r1) * t);
        uint8_t g = (uint8_t)(g1 + (g2 - g1) * t);
        uint8_t b = (uint8_t)(b1 + (b2 - b1) * t);
        uint32_t rgb = ((uint32_t)r << 16) | ((uint32_t)g << 8) | b;
        fb_fill_rect(x, y + row, w, 1, to_be565(rgb));
    }
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_fill_round_rect(int argc, py_StackRef argv) {
    if (argc < 5) return TypeError("expected 5 or 6 args");
    int x = 0, y = 0, w = 0, h = 0, r = 6;
    py_num_to_int(py_arg(0), &x);
    py_num_to_int(py_arg(1), &y);
    py_num_to_int(py_arg(2), &w);
    py_num_to_int(py_arg(3), &h);
    py_num_to_int(py_arg(4), &r);
    uint32_t c = argc >= 6 ? py_num_to_u32(py_arg(5)) : 0xFFFFu;
    fb_fill_round_rect(x, y, w, h, r, to_be565(c));
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_round_rect(int argc, py_StackRef argv) {
    if (argc < 5) return TypeError("expected 5 or 6 args");
    int x = 0, y = 0, w = 0, h = 0, r = 6;
    py_num_to_int(py_arg(0), &x);
    py_num_to_int(py_arg(1), &y);
    py_num_to_int(py_arg(2), &w);
    py_num_to_int(py_arg(3), &h);
    py_num_to_int(py_arg(4), &r);
    uint32_t c = argc >= 6 ? py_num_to_u32(py_arg(5)) : 0xFFFFu;
    fb_round_rect(x, y, w, h, r, to_be565(c));
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_circle(int argc, py_StackRef argv) {
    if (argc < 3) return TypeError("expected 3 or 4 args");
    int cx = 0, cy = 0, r = 1;
    py_num_to_int(py_arg(0), &cx);
    py_num_to_int(py_arg(1), &cy);
    py_num_to_int(py_arg(2), &r);
    uint32_t c = argc >= 4 ? py_num_to_u32(py_arg(3)) : 0xFFFFu;
    fb_circle(cx, cy, r, to_be565(c));
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_line(int argc, py_StackRef argv) {
    if (argc < 4) return TypeError("expected 4 or 5 args");
    int x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    py_num_to_int(py_arg(0), &x0);
    py_num_to_int(py_arg(1), &y0);
    py_num_to_int(py_arg(2), &x1);
    py_num_to_int(py_arg(3), &y1);
    uint32_t c = argc >= 5 ? py_num_to_u32(py_arg(4)) : 0xFFFFu;
    fb_line(x0, y0, x1, y1, to_be565(c));
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_pixel(int argc, py_StackRef argv) {
    if (argc < 2) return TypeError("expected 2 or 3 args");
    int x = 0, y = 0;
    py_num_to_int(py_arg(0), &x);
    py_num_to_int(py_arg(1), &y);
    uint32_t c = argc >= 3 ? py_num_to_u32(py_arg(2)) : 0xFFFFu;
    fb_put_px(x, y, to_be565(c));
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_text(int argc, py_StackRef argv) {
    if (argc < 3) return TypeError("expected 3..5 args");
    int x = 0, y = 0, scale = 1;
    py_num_to_int(py_arg(0), &x);
    py_num_to_int(py_arg(1), &y);
    const char *txt = "";
    if (py_isstr(py_arg(2))) {
        txt = py_tostr(py_arg(2));
    } else if (py_str(py_arg(2))) {
        txt = py_tostr(py_retval());
    }
    uint32_t c = argc >= 4 ? py_num_to_u32(py_arg(3)) : 0xFFFFu;
    if (argc >= 5) py_num_to_int(py_arg(4), &scale);
    fb_draw_text(x, y, txt, to_be565(c), scale);
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_sprite_map(int argc, py_StackRef argv) {
    if (argc < 4) return TypeError("expected 4 or 5 args");
    int sx = 0, sy = 0, scale = 2;
    py_num_to_int(py_arg(0), &sx);
    py_num_to_int(py_arg(1), &sy);
    if (argc >= 5) py_num_to_int(py_arg(4), &scale);
    if (scale < 1) scale = 1;

    py_Ref rows = py_arg(2);
    py_Ref pal = py_arg(3);
    if (!py_islist(rows) && !py_istuple(rows)) {
        py_newnone(py_retval());
        return true;
    }
    int n_rows = py_islist(rows) ? py_list_len(rows) : py_tuple_len(rows);
    for (int ry = 0; ry < n_rows; ry++) {
        py_Ref r_item = py_islist(rows) ? py_list_getitem(rows, ry) : py_tuple_getitem(rows, ry);
        if (!py_isstr(r_item)) continue;
        const char *line = py_tostr(r_item);
        for (int rx = 0; line[rx] != '\0'; rx++) {
            char key_str[2] = {line[rx], '\0'};
            if (line[rx] == '.' || line[rx] == ' ') continue;
            if (py_isdict(pal)) {
                int found = py_dict_getitem_by_str(pal, key_str);
                if (found == 1) {
                    py_Ref cval = py_retval();
                    uint32_t col = 0;
                    if (py_isint(cval)) {
                        col = py_num_to_u32(cval);
                    } else if (py_isstr(cval)) {
                        const char *cs = py_tostr(cval);
                        if (cs[0] == '#') col = (uint32_t)strtoul(cs + 1, NULL, 16);
                        else continue;
                    } else {
                        continue;
                    }
                    fb_fill_rect(sx + rx * scale, sy + ry * scale, scale, scale, to_be565(col));
                }
            }
        }
    }
    py_newnone(py_retval());
    return true;
}

static bool fn_screen_flush(int argc, py_StackRef argv) {
    (void)argc; (void)argv;
    fb_flush();
    py_newnone(py_retval());
    return true;
}

static int parse_key_index(py_Ref ref) {
    if (py_isint(ref)) {
        py_i64 iv;
        py_castint(ref, &iv);
        return (iv >= 0 && iv <= 2) ? (int)iv : -1;
    }
    if (py_isstr(ref)) {
        const char *s = py_tostr(ref);
        if (strcasecmp(s, "up") == 0) return 0;
        if (strcasecmp(s, "down") == 0) return 1;
        if (strcasecmp(s, "confirm") == 0) return 2;
    }
    return -1;
}

static bool fn_keys_pressed(int argc, py_StackRef argv) {
    if (argc < 1) return TypeError("expected 1 arg");
    int k = parse_key_index(py_arg(0));
    bool hit = false;
    if (k >= 0 && s_key_pressed[k]) {
        s_key_pressed[k] = false;
        hit = true;
    }
    py_newbool(py_retval(), hit);
    return true;
}

static bool fn_keys_long_pressed(int argc, py_StackRef argv) {
    if (argc < 1) return TypeError("expected 1 or 2 args");
    int k = parse_key_index(py_arg(0));
    bool hit = false;
    if (k >= 0 && s_key_long[k]) {
        s_key_long[k] = false;
        hit = true;
    }
    py_newbool(py_retval(), hit);
    return true;
}

static bool fn_keys_is_down(int argc, py_StackRef argv) {
    if (argc < 1) return TypeError("expected 1 arg");
    int k = parse_key_index(py_arg(0));
    py_newbool(py_retval(), k >= 0 ? s_key_down[k] : false);
    return true;
}

static bool fn_nvs_get(int argc, py_StackRef argv) {
    if (argc < 2) return TypeError("expected 2 args");
    const char *ns = py_tostr(py_arg(0));
    const char *key = py_tostr(py_arg(1));
    nvs_handle_t h;
    if (nvs_open(ns, NVS_READONLY, &h) != ESP_OK) {
        py_newnone(py_retval());
        return true;
    }
    size_t len = 0;
    if (nvs_get_str(h, key, NULL, &len) == ESP_OK && len > 0) {
        char *buf = malloc(len);
        if (buf && nvs_get_str(h, key, buf, &len) == ESP_OK) {
            py_newstr(py_retval(), buf);
        } else {
            py_newnone(py_retval());
        }
        free(buf);
    } else {
        py_newnone(py_retval());
    }
    nvs_close(h);
    return true;
}

static bool fn_nvs_set(int argc, py_StackRef argv) {
    if (argc < 3) return TypeError("expected 3 args");
    const char *ns = py_tostr(py_arg(0));
    const char *key = py_tostr(py_arg(1));
    const char *val = py_isstr(py_arg(2)) ? py_tostr(py_arg(2)) : "";
    nvs_handle_t h;
    if (nvs_open(ns, NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_str(h, key, val);
        nvs_commit(h);
        nvs_close(h);
    }
    py_newnone(py_retval());
    return true;
}

static bool fn_audio_tone(int argc, py_StackRef argv) {
    float freq = 440.0f;
    int ms = 100;
    int wave = 0;
    float vol = 0.25f;
    if (argc >= 1) { int f = 440; py_num_to_int(py_arg(0), &f); freq = (float)f; }
    if (argc >= 2) py_num_to_int(py_arg(1), &ms);
    if (argc >= 3 && py_isstr(py_arg(2))) {
        const char *w = py_tostr(py_arg(2));
        if (strcmp(w, "square") == 0) wave = 1;
        else if (strcmp(w, "triangle") == 0) wave = 2;
    }
    if (argc >= 4 && py_isfloat(py_arg(3))) {
        double v; py_castfloat(py_arg(3), &v); vol = (float)v;
    }
    enqueue_tone(freq, ms, vol, wave);
    py_newnone(py_retval());
    return true;
}

static bool fn_audio_play_sfx(int argc, py_StackRef argv) {
    const char *name = argc >= 1 && py_isstr(py_arg(0)) ? py_tostr(py_arg(0)) : "click";
    if (strcasecmp(name, "woodfish") == 0) {
        enqueue_tone(420.0f, 95, 0.35f, 0);
        enqueue_tone(210.0f, 120, 0.20f, 0);
    } else if (strcasecmp(name, "coin") == 0) {
        enqueue_tone(988.0f, 70, 0.16f, 1);
        enqueue_tone(1319.0f, 160, 0.16f, 1);
    } else if (strcasecmp(name, "jump") == 0) {
        enqueue_tone(320.0f, 70, 0.22f, 2);
        enqueue_tone(540.0f, 100, 0.20f, 2);
    } else if (strcasecmp(name, "powerup") == 0 || strcasecmp(name, "win") == 0) {
        enqueue_tone(523.0f, 75, 0.22f, 2);
        enqueue_tone(659.0f, 75, 0.22f, 2);
        enqueue_tone(784.0f, 140, 0.24f, 2);
    } else if (strcasecmp(name, "hit") == 0 || strcasecmp(name, "fail") == 0) {
        enqueue_tone(180.0f, 110, 0.24f, 1);
        enqueue_tone(120.0f, 140, 0.20f, 1);
    } else {
        enqueue_tone(680.0f, 40, 0.18f, 0);
    }
    py_newnone(py_retval());
    return true;
}

static bool fn_audio_melody(int argc, py_StackRef argv) {
    (void)argc; (void)argv;
    enqueue_tone(523.0f, 90, 0.2f, 2);
    enqueue_tone(659.0f, 120, 0.2f, 2);
    py_newnone(py_retval());
    return true;
}

static bool fn_time_ticks_ms(int argc, py_StackRef argv) {
    (void)argc; (void)argv;
    py_newint(py_retval(), (py_i64)(esp_timer_get_time() / 1000LL));
    return true;
}

static bool fn_time_ticks_diff(int argc, py_StackRef argv) {
    if (argc < 2) return TypeError("expected 2 args");
    py_i64 a = 0, b = 0;
    py_castint(py_arg(0), &a);
    py_castint(py_arg(1), &b);
    py_newint(py_retval(), a - b);
    return true;
}

static bool fn_time_sleep_ms(int argc, py_StackRef argv) {
    int ms = 10;
    if (argc >= 1) py_num_to_int(py_arg(0), &ms);
    if (ms < 1) ms = 1;
    vTaskDelay(pdMS_TO_TICKS(ms));
    py_newnone(py_retval());
    return true;
}

static void register_passport_sdk(void) {
    py_GlobalRef time_mod = py_getmodule("time");
    if (!time_mod) time_mod = py_newmodule("time");
    py_bindfunc(time_mod, "ticks_ms", fn_time_ticks_ms);
    py_bindfunc(time_mod, "ticks_diff", fn_time_ticks_diff);
    py_bindfunc(time_mod, "sleep_ms", fn_time_sleep_ms);

    py_GlobalRef sdk = py_newmodule("passport_sdk");
    py_GlobalRef scr = py_newmodule("passport_sdk.screen");
    py_bindfunc(scr, "clear", fn_screen_clear);
    py_bindfunc(scr, "fill", fn_screen_clear);
    py_bindfunc(scr, "fill_rect", fn_screen_fill_rect);
    py_bindfunc(scr, "rect", fn_screen_rect);
    py_bindfunc(scr, "draw_rect", fn_screen_rect);
    py_bindfunc(scr, "gradient_v", fn_screen_gradient_v);
    py_bindfunc(scr, "fill_round_rect", fn_screen_fill_round_rect);
    py_bindfunc(scr, "round_rect", fn_screen_round_rect);
    py_bindfunc(scr, "circle", fn_screen_circle);
    py_bindfunc(scr, "fill_circle", fn_screen_circle);
    py_bindfunc(scr, "line", fn_screen_line);
    py_bindfunc(scr, "pixel", fn_screen_pixel);
    py_bindfunc(scr, "text", fn_screen_text);
    py_bindfunc(scr, "draw_text", fn_screen_text);
    py_bindfunc(scr, "sprite_map", fn_screen_sprite_map);
    py_bindfunc(scr, "flush", fn_screen_flush);
    py_bindfunc(scr, "show", fn_screen_flush);
    py_bindfunc(scr, "update", fn_screen_flush);
    py_setdict(sdk, py_name("screen"), scr);

    py_GlobalRef keys_mod = py_newmodule("passport_sdk.keys");
    py_newint(py_r0(), 0); py_setdict(keys_mod, py_name("UP"), py_r0());
    py_newint(py_r0(), 1); py_setdict(keys_mod, py_name("DOWN"), py_r0());
    py_newint(py_r0(), 2); py_setdict(keys_mod, py_name("CONFIRM"), py_r0());
    py_bindfunc(keys_mod, "pressed", fn_keys_pressed);
    py_bindfunc(keys_mod, "long_pressed", fn_keys_long_pressed);
    py_bindfunc(keys_mod, "is_down", fn_keys_is_down);
    py_setdict(sdk, py_name("keys"), keys_mod);

    py_GlobalRef nvs_mod = py_newmodule("passport_sdk.nvs");
    py_bindfunc(nvs_mod, "get", fn_nvs_get);
    py_bindfunc(nvs_mod, "set", fn_nvs_set);
    py_setdict(sdk, py_name("nvs"), nvs_mod);

    py_GlobalRef aud_mod = py_newmodule("passport_sdk.audio");
    py_bindfunc(aud_mod, "tone", fn_audio_tone);
    py_bindfunc(aud_mod, "play_sfx", fn_audio_play_sfx);
    py_bindfunc(aud_mod, "melody", fn_audio_melody);
    py_setdict(sdk, py_name("audio"), aud_mod);
}

// ===== 讀取 @0x200000 "aipb" 分割區並載入 main.py + font16.bin =====
static char *load_aipb_bundle(void) {
    const esp_partition_t *part = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, 0x99, "aipb");
    if (!part) {
        ESP_LOGW(TAG, "找不到 aipb 分割區");
        return NULL;
    }
    uint8_t hdr[8];
    if (esp_partition_read(part, 0, hdr, 8) != ESP_OK) return NULL;
    if (memcmp(hdr, "AIPB", 4) != 0) {
        ESP_LOGW(TAG, "aipb 分割區尚無有效資料包 (magic=%02x%02x%02x%02x)", hdr[0], hdr[1], hdr[2], hdr[3]);
        return NULL;
    }
    uint16_t count = (uint16_t)hdr[6] | ((uint16_t)hdr[7] << 8);
    if (count == 0 || count > 64) return NULL;

    size_t cursor = 8;
    // 先掃描一遍計算目錄大小以定位 data 區起點
    uint16_t *name_lens = calloc(count, sizeof(uint16_t));
    uint32_t *data_lens = calloc(count, sizeof(uint32_t));
    char **names = calloc(count, sizeof(char *));
    for (uint16_t i = 0; i < count; i++) {
        uint8_t nl_buf[2];
        esp_partition_read(part, cursor, nl_buf, 2);
        cursor += 2;
        uint16_t nl = (uint16_t)nl_buf[0] | ((uint16_t)nl_buf[1] << 8);
        name_lens[i] = nl;
        names[i] = calloc(nl + 1, 1);
        esp_partition_read(part, cursor, names[i], nl);
        cursor += nl;
        uint8_t dl_buf[4];
        esp_partition_read(part, cursor, dl_buf, 4);
        cursor += 4;
        data_lens[i] = (uint32_t)dl_buf[0] | ((uint32_t)dl_buf[1] << 8) | ((uint32_t)dl_buf[2] << 16) | ((uint32_t)dl_buf[3] << 24);
    }

    char *main_py = NULL;
    size_t data_cursor = cursor;
    for (uint16_t i = 0; i < count; i++) {
        uint32_t dlen = data_lens[i];
        if (strcmp(names[i], "main.py") == 0 && dlen > 0 && dlen < 256 * 1024) {
            main_py = malloc(dlen + 1);
            if (main_py) {
                esp_partition_read(part, data_cursor, main_py, dlen);
                main_py[dlen] = '\0';
            }
        } else if (strcmp(names[i], "font16.bin") == 0 && dlen > 8 && dlen < 512 * 1024) {
            s_font_buf = malloc(dlen);
            if (s_font_buf && esp_partition_read(part, data_cursor, s_font_buf, dlen) == ESP_OK) {
                if (memcmp(s_font_buf, "FNT1", 4) == 0) {
                    memcpy(&s_font_count, s_font_buf + 4, 4);
                    if (8 + s_font_count * sizeof(fnt1_glyph_t) <= dlen) {
                        s_font_glyphs = (fnt1_glyph_t *)(s_font_buf + 8);
                        ESP_LOGI(TAG, "已載入 font16.bin (%lu glyphs)", (unsigned long)s_font_count);
                    }
                }
            }
        }
        data_cursor += dlen;
        free(names[i]);
    }
    free(names);
    free(name_lens);
    free(data_lens);
    return main_py;
}

static void show_error_screen(const char *title, const char *detail) {
    fb_clear(to_be565(0x0b1020));
    fb_fill_round_rect(14, 24, 212, 272, 14, to_be565(0x131a2e));
    fb_round_rect(14, 24, 212, 272, 14, to_be565(0xef4444));
    fb_draw_text(26, 40, title, to_be565(0xfbbf24), 2);
    // 簡單斷行顯示
    int y = 76;
    char line[30];
    int idx = 0;
    for (int i = 0; detail && detail[i] && y < 276; i++) {
        if (detail[i] == '\n' || idx >= 28) {
            line[idx] = '\0';
            fb_draw_text(24, y, line, to_be565(0xe2e8f0), 1);
            y += 14;
            idx = 0;
            if (detail[i] == '\n') continue;
        }
        line[idx++] = detail[i];
    }
    if (idx > 0 && y < 276) {
        line[idx] = '\0';
        fb_draw_text(24, y, line, to_be565(0xe2e8f0), 1);
    }
    fb_flush();
}

static void python_vm_task(void *arg) {
    (void)arg;
    char *main_py = load_aipb_bundle();
    if (!main_py) {
        show_error_screen("AIPB Empty", "No main.py at 0x200000.\nFlash app via Workshop.");
        vTaskDelete(NULL);
        return;
    }

    py_initialize();
    register_passport_sdk();

    ESP_LOGI(TAG, "開始執行 main.py (%u bytes)", (unsigned)strlen(main_py));
    if (!py_exec(main_py, "main.py", EXEC_MODE, NULL)) {
        char *err = py_formatexc();
        ESP_LOGE(TAG, "Python Error:\n%s", err ? err : "unknown");
        show_error_screen("Python Error", err ? err : "Execution failed");
        free(err);
    }
    free(main_py);
    vTaskDelete(NULL);
}

void app_main(void) {
    esp_err_t ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        nvs_flash_erase();
        nvs_flash_init();
    }

    bsp_i2c_init();
    if (bsp_display_init() == ESP_OK) {
        s_panel = bsp_display_panel();
        bsp_display_backlight(85);
    }
    s_fb = calloc(LCD_W * LCD_H, sizeof(uint16_t));
    if (s_fb) {
        fb_clear(to_be565(0x0b1020));
        fb_draw_text(38, 148, "AI Passport", to_be565(0x38bdf8), 2);
        fb_flush();
    }

    bsp_button_init(on_bsp_button, NULL);

    if (bsp_audio_init() == ESP_OK) {
        if (bsp_audio_set_format(16000, 16, 1) == ESP_OK) {
            bsp_audio_set_volume(75);
            s_audio_ready = true;
            s_audio_q = xQueueCreate(16, sizeof(audio_cmd_t));
            xTaskCreate(audio_worker_task, "audio_sfx", 3072, NULL, 4, NULL);
        }
    }

    // PocketPy VM 需較大堆疊 (24KB)
    xTaskCreate(python_vm_task, "pocketpy_vm", 24576, NULL, 5, NULL);
}
