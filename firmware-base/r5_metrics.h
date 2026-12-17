#pragma once
#include "py/gc.h"
// All VM heap sampling runs on the interpreter task. The trial monitor
// reads the latest counters without traversing the VM heap itself.
static volatile unsigned gc_runs,gc_max_us,mp_min_free=~0u,mp_min_block=~0u;
static volatile unsigned vm_error,mp_pool,slow_frames;
static volatile unsigned key_start[3],long_ms;
static unsigned gc_start;
void r5_gc_begin(void){ gc_start=(unsigned)esp_timer_get_time(); }
void r5_gc_end(void){
    unsigned us=(unsigned)esp_timer_get_time()-gc_start;
    if(us>gc_max_us)gc_max_us=us;
    gc_runs++;
}
void r5_exception(int memory){ vm_error=memory?1:2; }
static void r5_sample(bool report){
    gc_info_t info;
    gc_info(&info);
    unsigned block=info.max_free*MICROPY_BYTES_PER_GC_BLOCK;
    if(info.free<mp_min_free)mp_min_free=info.free;
    if(block<mp_min_block)mp_min_block=block;
    if(report)ESP_LOGI(TAG,"R5 frames=%u timeMs=%u gc=%u maxGcUs=%u free=%u low=%u block=%u minBlock=%u gapMs=%u over100=%u audioDrops=%u longMs=%u err=%u",
        draws,(unsigned)(esp_timer_get_time()/1000),gc_runs,gc_max_us,(unsigned)info.free,mp_min_free,block,mp_min_block,max_gap,slow_frames,drops,long_ms,vm_error);
}
