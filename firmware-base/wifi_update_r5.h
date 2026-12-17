
// Optional recovery boot. The VM, speaker and Wi-Fi never run concurrently.
#include "esp_wifi.h"
#include "esp_event.h"
#include "esp_http_server.h"
#include "esp_random.h"
#include "esp_system.h"
#include "mbedtls/sha256.h"
static uint8_t selected;
static bool save_selection(uint8_t value){
    nvs_handle_t h;
    if(nvs_open("aip_update",NVS_READWRITE,&h)!=ESP_OK)return false;
    bool ok=nvs_set_u8(h,"slot",value)==ESP_OK && nvs_commit(h)==ESP_OK;
    nvs_close(h);
    return ok;
}
static const esp_partition_t *active_partition(void){
    return esp_partition_find_first(ESP_PARTITION_TYPE_DATA,0x99+selected,
       selected==1?"slotA":selected==2?"slotB":"aipb");
}

#include "bsp_battery.h"
#include "esp_heap_caps.h"
#include "esp_mac.h"
#include "lwip/sockets.h"
#include "qrcodegen.h"
#include "qrcodegen.c"
#include "portal.h"
static char ssid[24];
static volatile bool busy;
static volatile uint32_t last_io;
static int soc;
static void metrics(const char *stage){
    unsigned caps=MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT;
    ESP_LOGI(TAG,"%s free=%u largest=%u min=%u stack=%u",stage,
      (unsigned)heap_caps_get_free_size(caps),(unsigned)heap_caps_get_largest_free_block(caps),
      (unsigned)heap_caps_get_minimum_free_size(caps),(unsigned)uxTaskGetStackHighWaterMark(NULL));
}
static bool record(const char *key,void *data,size_t size,bool put){
    nvs_handle_t h;
    if(nvs_open("aip_update",put?NVS_READWRITE:NVS_READONLY,&h)!=ESP_OK)return false;
    size_t n=size;
    bool ok=put?(nvs_set_blob(h,key,data,size)==ESP_OK&&nvs_commit(h)==ESP_OK):
                (nvs_get_blob(h,key,data,&n)==ESP_OK&&n==size);
    nvs_close(h);return ok;
}
static volatile bool trial;

typedef struct {
    char digest[65];
    unsigned accepted,elapsed,first,frames,gap,minimum,largest,rejected;
    unsigned pool,free_low,block_low,collections,gc_us,late,fault,held;
} health_t;
static esp_err_t health_page(httpd_req_t *req){
    health_t h;
    if(!record("health5",&h,sizeof h,false))return httpd_resp_send_404(req);
    char json[768];
    snprintf(json,sizeof json,"{\"sha256\":\"%.64s\",\"accepted\":%u,\"elapsedMs\":%u,\"firstBootMs\":%u,\"frames\":%u,\"maxGapMs\":%u,\"minHeap\":%u,\"minLargestBlock\":%u,\"audioDrops\":%u,\"vmPool\":%u,\"vmMinFree\":%u,\"vmMinBlock\":%u,\"gcRuns\":%u,\"gcMaxUs\":%u,\"over100Ms\":%u,\"fault\":%u,\"longPressMs\":%u}",
        h.digest,h.accepted,h.elapsed,h.first,h.frames,h.gap,h.minimum,h.largest,h.rejected,h.pool,h.free_low,h.block_low,h.collections,h.gc_us,h.late,h.fault,h.held);
    httpd_resp_set_type(req,"application/json");
    httpd_resp_set_hdr(req,"Cache-Control","no-store");
    httpd_resp_set_hdr(req,"Content-Disposition","attachment; filename=passport-health.json");
    return httpd_resp_sendstr(req,json);
}
static void monitor(void *unused){
    unsigned prev=0,healthy=0,caps=MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT;
    health_t h={.largest=~0u};
    uint8_t digest[32]={0};
    record("digest",digest,32,false);
    for(int i=0;i<32;i++)snprintf(h.digest+i*2,3,"%02x",digest[i]);
    int64_t started=esp_timer_get_time();
    for(int i=0;i<40;i++){
        vTaskDelay(pdMS_TO_TICKS(500));
        unsigned t=yields,block=heap_caps_get_largest_free_block(caps);
        if(block<h.largest)h.largest=block;
        healthy=t!=prev?healthy+1:0;
        prev=t;
        h.elapsed=(esp_timer_get_time()-started)/1000;
        if(vm_error)break;
        if(h.elapsed>=15000&&draws&&healthy>=6&&t>=10){
            h.accepted=save_selection(selected);
            break;
        }
    }
    h.first=first_ms;h.frames=draws;h.gap=max_gap;
    h.minimum=heap_caps_get_minimum_free_size(caps);h.rejected=drops;
    h.pool=mp_pool;h.free_low=mp_min_free==~0u?0:mp_min_free;
    h.block_low=mp_min_block==~0u?0:mp_min_block;
    h.collections=gc_runs;h.gc_us=gc_max_us;h.late=slow_frames;
    h.fault=vm_error?vm_error:(h.accepted?0:4);h.held=long_ms;
    record("health5",&h,sizeof h,true);
    if(!h.accepted)esp_restart();
    trial=false;metrics("trial accepted");vTaskDelete(NULL);
}
static void start_trial(void){
    uint8_t next=0,clear=0;
    if(record("trial",&next,1,false)&&next>=1&&next<=2&&record("trial",&clear,1,true)){
        selected=next;trial=true;
        if(!active_partition()||xTaskCreate(monitor,"trial",4096,NULL,8,NULL)!=pdPASS)esp_restart();
    }
}
typedef struct {uint8_t hash[32];uint32_t size,offset,target;} progress_t;
static progress_t progress;
static esp_err_t redirect_page(httpd_req_t *r);
static esp_err_t page(httpd_req_t *r){
    if(httpd_req_get_hdr_value_len(r,"Host")>0){char host[32];if(httpd_req_get_hdr_value_str(r,"Host",host,sizeof(host))!=ESP_OK||(strcmp(host,"192.168.4.1")&&strcmp(host,"192.168.4.1:80")))return redirect_page(r);}
    httpd_resp_set_hdr(r,"Cache-Control","no-store");
    httpd_resp_set_hdr(r,"X-Frame-Options","DENY");
    return httpd_resp_sendstr(r,portal);
}
static esp_err_t status_page(httpd_req_t *r){
    char hash[65],json[300];
    for(int i=0;i<32;i++)sprintf(hash+2*i,"%02x",progress.hash[i]);
    snprintf(json,sizeof(json),"{\"device\":\"%s\",\"hash\":\"%s\",\"offset\":%u,\"battery\":%d,\"free\":%u,\"largest\":%u,\"stack\":%u}",
        ssid,hash,(unsigned)progress.offset,soc,(unsigned)esp_get_free_heap_size(),
        (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT),
        (unsigned)uxTaskGetStackHighWaterMark(NULL));
    httpd_resp_set_hdr(r,"Cache-Control","no-store");
    httpd_resp_set_type(r,"application/json");return httpd_resp_sendstr(r,json);
}
static esp_err_t redirect_page(httpd_req_t *r){
    httpd_resp_set_status(r,"302 Found");httpd_resp_set_hdr(r,"Location","http://192.168.4.1/");
    return httpd_resp_sendstr(r,"Passport");
}
static bool receive_all(httpd_req_t *r,uint8_t *buf,size_t n){
    while(n){
        int got=httpd_req_recv(r,(char*)buf,n);
        if(got<=0)return false;
        n-=got;buf+=got;
    }
    return true;
}
static bool valid_bundle(const esp_partition_t *p,size_t n){
    uint8_t b[256];
    if(n<8||esp_partition_read(p,0,b,8)!=ESP_OK||memcmp(b,"AIPB\1\0",6))return false;
    unsigned count=b[6]|b[7]<<8;
    if(!count||count>64)return false;
    size_t pos=8,total=0,font_offset=0;
    uint32_t font_len=0;
    bool main_found=false;
    for(unsigned i=0;i<count;i++){
        uint16_t len;uint32_t size;
        if(pos+2>n||esp_partition_read(p,pos,&len,2)!=ESP_OK||!len||len>255)return false;
        pos+=2;
        if(pos+len+4>n||esp_partition_read(p,pos,b,len)!=ESP_OK||memchr(b,0,len))return false;
        b[len]=0;pos+=len;
        if(esp_partition_read(p,pos,&size,4)!=ESP_OK||size>n-total)return false;
        pos+=4;
        if(!strcmp((char*)b,"main.py")){
            if(main_found||!size||size>32768)return false;
            main_found=true;
        }
        if(!strcmp((char*)b,"font16.bin")){
            if(font_len||size<8||size>65536)return false;
            font_len=size;font_offset=total;
        }
        total+=size;
    }
    if(!main_found||pos+total!=n)return false;
    if(font_len){
        uint32_t glyphs;
        if(esp_partition_read(p,pos+font_offset,b,8)!=ESP_OK||memcmp(b,"FNT1",4))return false;
        memcpy(&glyphs,b+4,4);
        if(glyphs>(font_len-8)/36 || 8+glyphs*36!=font_len)return false;
    }
    return true;
}

#define BLOCK 65536
static esp_err_t install_block(httpd_req_t *r){
    char header[24];uint8_t actual[32],buf[1024];
    uint32_t target=selected==1?2:1;
    const esp_partition_t *p=esp_partition_find_first(ESP_PARTITION_TYPE_DATA,0x99+target,target==1?"slotA":"slotB");
    progress_t incoming={0};
    if(!p||r->content_len<=40||r->content_len>BLOCK+40||
       httpd_req_get_hdr_value_str(r,"X-Passport",header,sizeof(header))!=ESP_OK||strcmp(header,ssid)||
       !receive_all(r,(uint8_t*)&incoming,40))return ESP_FAIL;
    incoming.target=target;
    size_t size=incoming.size,start=incoming.offset,len=r->content_len-40;
    if(size<8||size>p->size||start>=size||start%BLOCK||len!=((size-start)>BLOCK?BLOCK:size-start)||
       (start&&memcmp(&incoming,&progress,sizeof(progress))))return ESP_FAIL;
    soc=bsp_battery_soc();
    if(soc<20)return httpd_resp_send_err(r,HTTPD_403_FORBIDDEN,"battery");
    if(start==0){
        if(!record("upload",&incoming,sizeof(incoming),true))return ESP_FAIL;
        progress=incoming;
    }
    metrics("before erase");
    if(esp_partition_erase_range(p,start,(len+4095)&~4095)!=ESP_OK)return ESP_FAIL;
    for(size_t i=0;i<len;){
        size_t n=len-i>sizeof(buf)?sizeof(buf):len-i;
        if(!receive_all(r,buf,n)||esp_partition_write(p,start+i,buf,n)!=ESP_OK)return ESP_FAIL;
        i+=n;
    }
    metrics("written");
    if(start+len<size){
        incoming.offset+=len;
        if(!record("upload",&incoming,sizeof(incoming),true))return ESP_FAIL;
        progress=incoming;return httpd_resp_sendstr(r,"next");
    }
    mbedtls_sha256_context hash;
    mbedtls_sha256_init(&hash);
    bool ok=mbedtls_sha256_starts(&hash,0)==0;
    for(size_t i=0;ok&&i<size;){
        size_t len=size-i>sizeof(buf)?sizeof(buf):size-i;
        ok=esp_partition_read(p,i,buf,len)==ESP_OK&&mbedtls_sha256_update(&hash,buf,len)==0;
        i+=len;
    }
    ok=ok&&mbedtls_sha256_finish(&hash,actual)==0;
    mbedtls_sha256_free(&hash);

    metrics("verified");
    bool valid=ok&&!memcmp(actual,incoming.hash,32)&&valid_bundle(p,size);
    memset(&progress,0,sizeof(progress));
    if(!record("upload",&progress,sizeof(progress),true)||!valid)
        return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid bundle");
    uint8_t next=target;
    if(!record("digest",actual,32,true)||!record("trial",&next,1,true))return ESP_FAIL;
    httpd_resp_sendstr(r,"ok");
    vTaskDelay(pdMS_TO_TICKS(800));esp_restart();return ESP_OK;
}
static esp_err_t install_app(httpd_req_t *r){
    busy=true;
    esp_err_t result=install_block(r);
    last_io=xTaskGetTickCount();busy=false;return result;
}
// Answer single IPv4 questions on the private AP only.
static void dns_poll(int fd){
    uint8_t b[512];struct sockaddr_in peer;socklen_t l=sizeof(peer);
    int n=recvfrom(fd,b,sizeof(b)-16,MSG_DONTWAIT,(struct sockaddr*)&peer,&l);
    if(n<17||b[2]&128||b[4]||b[5]!=1)return;
    int i=12;
    while(i<n&&b[i]){if(b[i]>63)return;i+=1+b[i];}
    if(i+5>n)return;
    bool a=!b[i+1]&&b[i+2]==1&&!b[i+3]&&b[i+4]==1;
    b[2]=0x81;b[3]=0x80;memset(b+6,0,6);b[7]=a;
    i+=5;
    const uint8_t answer[]={192,12,0,1,0,1,0,0,0,0,0,4,192,168,4,1};
    if(a){memcpy(b+i,answer,sizeof(answer));i+=sizeof(answer);}
    sendto(fd,b,i,0,(struct sockaddr*)&peer,l);
}
static void update_if_requested(void){
    nvs_handle_t h;
    if(nvs_open("aip_update",NVS_READONLY,&h)==ESP_OK){
        nvs_get_u8(h,"slot",&selected);nvs_close(h);
    }
    if(selected>2||!active_partition())selected=0;
    vTaskDelay(pdMS_TO_TICKS(650));
    uint8_t clear=0;
    if(s_key_down[1]){
        record("trial",&clear,1,true);
        if(save_selection(0))selected=0;
        return;
    }
    if(!s_key_down[0]||!s_panel){start_trial();return;}
    record("trial",&clear,1,true);
    metrics("update");
    soc=bsp_battery_init()==ESP_OK?bsp_battery_soc():-1;
    if(soc<20){
        s_fb=calloc(LCD_W*16,sizeof(uint16_t));
        if(s_fb){
            fb_draw_text(20,0,soc<0?"Battery unavailable":"Charge to 20%",0xffff,1);
            esp_lcd_panel_draw_bitmap(s_panel,0,125,LCD_W,141,s_fb);
            ESP_ERROR_CHECK(esp_lcd_panel_io_tx_param(bsp_display_io(),-1,NULL,0));
        }
        vTaskDelay(pdMS_TO_TICKS(3500));esp_restart();
    }
    record("upload",&progress,sizeof(progress),false);
    if(progress.target!=(selected==1?2:1)||progress.offset>=progress.size)memset(&progress,0,sizeof(progress));
    free(s_fb);s_fb=NULL;
    metrics("released LCD");
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_create_default_wifi_ap();
    wifi_init_config_t init=WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_AP));
    uint8_t mac[6];ESP_ERROR_CHECK(esp_wifi_get_mac(WIFI_IF_AP,mac));
    snprintf(ssid,sizeof(ssid),"Passport-%02X%02X%02X",mac[3],mac[4],mac[5]);
    wifi_config_t cfg={.ap={.max_connection=1,.authmode=WIFI_AUTH_WPA2_PSK}};
    strcpy((char*)cfg.ap.ssid,ssid);cfg.ap.channel=1+5*(mac[5]%3);
    // Start with a random temporary secret, then regenerate with the radio running.
    snprintf((char*)cfg.ap.password,64,"%08lx%08lx",(unsigned long)esp_random(),(unsigned long)esp_random());
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP,&cfg));
    ESP_ERROR_CHECK(esp_wifi_start());
    snprintf((char*)cfg.ap.password,64,"%08lx%08lx",(unsigned long)esp_random(),(unsigned long)esp_random());
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP,&cfg));

    metrics("softAP");
    char wifi[128];snprintf(wifi,sizeof(wifi),"WIFI:T:WPA;S:%s;P:%s;;",ssid,cfg.ap.password);
    uint8_t qr[qrcodegen_BUFFER_LEN_FOR_VERSION(5)],tmp[sizeof(qr)];
    bool encoded=qrcodegen_encodeText(wifi,tmp,qr,qrcodegen_Ecc_MEDIUM,1,5,qrcodegen_Mask_AUTO,false);
    int side=encoded?qrcodegen_getSize(qr):0;
    uint16_t *strip=calloc(240*16,2);if(!strip)esp_restart();
    s_fb=strip;
    for(int y=0;y<320;y+=16){
        memset(strip,0,240*16*2);
        if(y==16)fb_draw_text(24,0,ssid,0xffff,2);
        if(y==240)fb_draw_text(24,0,(char*)cfg.ap.password,0xffff,2);
        if(y==272)fb_draw_text(30,0,"http://192.168.4.1",0xffff,1);
        if(y==288)fb_draw_text(30,0,"5 min idle / OK: exit",0xffff,1);
        if(encoded)for(int row=0;row<16;row++)for(int x=20;x<220;x++){
            int yy=y+row;
            if(yy>=36&&yy<236&&!qrcodegen_getModule(qr,(x-20)/4-25+side/2,(yy-36)/4-25+side/2))
                strip[row*240+x]=0xffff;
        }
        esp_lcd_panel_draw_bitmap(s_panel,0,y,240,y+16,strip);
        ESP_ERROR_CHECK(esp_lcd_panel_io_tx_param(bsp_display_io(),-1,NULL,0));
        vTaskDelay(pdMS_TO_TICKS(15));
    }
    free(strip);s_fb=NULL;
    httpd_config_t config=HTTPD_DEFAULT_CONFIG();config.stack_size=8192;
    config.uri_match_fn=httpd_uri_match_wildcard;config.lru_purge_enable=true;config.max_open_sockets=4;
    httpd_handle_t server=NULL;ESP_ERROR_CHECK(httpd_start(&server,&config));
    httpd_uri_t routes[]={{.uri="/",.method=HTTP_GET,.handler=page},
       {.uri="/health",.method=HTTP_GET,.handler=health_page},
       {.uri="/status",.method=HTTP_GET,.handler=status_page},
       {.uri="/install",.method=HTTP_POST,.handler=install_app},
       {.uri="/*",.method=HTTP_GET,.handler=redirect_page}};
    for(int i=0;i<5;i++)ESP_ERROR_CHECK(httpd_register_uri_handler(server,&routes[i]));
    int fd=socket(AF_INET,SOCK_DGRAM,0);
    struct sockaddr_in addr={.sin_family=AF_INET,.sin_port=htons(53),.sin_addr.s_addr=inet_addr("192.168.4.1")};
    if(fd>=0&&bind(fd,(struct sockaddr*)&addr,sizeof(addr))<0){close(fd);fd=-1;}
    metrics("portal");last_io=xTaskGetTickCount();
    while(busy||(!s_key_pressed[2]&&(uint32_t)(xTaskGetTickCount()-last_io)<pdMS_TO_TICKS(300000))){
        if(fd>=0)dns_poll(fd);
        vTaskDelay(pdMS_TO_TICKS(30));
    }
    esp_restart();
}
