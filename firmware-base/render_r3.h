// Index zero is always black. Preserve existing indices until a full clear.
static uint8_t *pixels;
static uint16_t colors[256];
static unsigned used=1;
static uint8_t ink(uint16_t c){
    static unsigned last;
    if(last<used && colors[last]==c)return last;
    for(unsigned i=0;i<used;i++)if(colors[i]==c)return last=i;
    if(used<256){colors[used]=c;return last=used++;}
    unsigned best=~0u;
    for(unsigned i=0;i<used;i++){
        int a=__builtin_bswap16(c),b=__builtin_bswap16(colors[i]);
        int r=(a>>11)-(b>>11),g=((a>>5)&63)-((b>>5)&63),d=(a&31)-(b&31);
        unsigned dist=4*r*r+g*g+4*d*d;
        if(dist<best){best=dist;last=i;}
    }
    return last;
}
static inline void fb_put_px(int x,int y,uint16_t c){
    if((unsigned)x>=LCD_W||(unsigned)y>=LCD_H)return;
    if(pixels)pixels[y*LCD_W+x]=ink(c);
    else if(s_fb&&y<16)s_fb[y*LCD_W+x]=c;
}
static void fb_clear(uint16_t c){
    used=1;
    if(pixels)memset(pixels,ink(c),LCD_W*LCD_H);
}
static void fb_fill_rect(int x,int y,int w,int h,uint16_t c){
    if(w<=0||h<=0||x>=LCD_W||y>=LCD_H)return;
    int xe=x>LCD_W-w?LCD_W:x+w,ye=y>LCD_H-h?LCD_H:y+h;
    if(x<0)x=0;
    if(y<0)y=0;
    if(x>=xe||y>=ye)return;
    if(!x&&!y&&xe==LCD_W&&ye==LCD_H&&pixels){fb_clear(c);return;}
    if(!pixels){
        for(;y<ye&&y<16;y++)for(int i=x;i<xe;i++)fb_put_px(i,y,c);
        return;
    }
    uint8_t id=ink(c);
    for(;y<ye;y++)memset(pixels+y*LCD_W+x,id,xe-x);
}
#ifndef __wasm__
#include "esp_lcd_panel_io.h"
static DMA_ATTR uint16_t lines[4*LCD_W];
#endif
static void fb_flush(void){
    if(!s_panel||!pixels)return;
    for(int y=0;y<LCD_H;y+=4){
#ifdef __wasm__
        uint16_t *out=s_fb+y*LCD_W;
#else
        uint16_t *out=lines;
#endif
        for(int j=0;j<4;j++){
            int row=y+j,dy=row<LCD_H/2?row:LCD_H-1-row;
            int a=SCREEN_RADIUS-1-dy;
            int lim=a>0?SCREEN_RADIUS-(int)sqrtf(SCREEN_RADIUS*SCREEN_RADIUS-a*a):0;
            for(int x=0;x<LCD_W;x++)*out++=(x<lim||x>=LCD_W-lim)?0:colors[pixels[row*LCD_W+x]];
        }
#ifndef __wasm__
        ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(s_panel,0,y,LCD_W,y+4,lines));
        ESP_ERROR_CHECK(esp_lcd_panel_io_tx_param(bsp_display_io(),-1,NULL,0));
#endif
    }
#ifdef __wasm__
    frame(s_fb);
#endif
}
