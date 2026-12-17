#include "py/runtime.h"
#include "py/objlist.h"
#include "py/objtuple.h"
#include "py/stackctrl.h"
#include "port/micropython_embed.h"
typedef mp_obj_t py_Ref;
typedef const mp_obj_t *py_StackRef;
typedef int64_t py_i64;
typedef double py_f64;
static mp_obj_t mp_result;
#define py_arg(i) argv[i]
#define py_retval() mp_result
#define py_newint(o,v) ((o)=mp_obj_new_int(v))
#define py_newbool(o,v) ((o)=mp_obj_new_bool(v))
#define py_newnone(o) ((o)=mp_const_none)
#define py_newstr(o,v) ((o)=mp_obj_new_str(v,strlen(v)))
#define py_isint mp_obj_is_int
#define py_isfloat mp_obj_is_float
#define py_isstr mp_obj_is_str
#define py_tostr mp_obj_str_get_str
#define py_castint(o,v) (*(v)=mp_obj_get_int(o))
#define py_castfloat(o,v) (*(v)=mp_obj_get_float(o))
#define py_islist(o) mp_obj_is_type(o,&mp_type_list)
#define py_istuple(o) mp_obj_is_type(o,&mp_type_tuple)
#define py_isdict(o) mp_obj_is_type(o,&mp_type_dict)
#define py_list_len(o) ((int)((mp_obj_list_t*)MP_OBJ_TO_PTR(o))->len)
#define py_tuple_len(o) ((int)((mp_obj_tuple_t*)MP_OBJ_TO_PTR(o))->len)
#define py_list_getitem(o,i) (((mp_obj_list_t*)MP_OBJ_TO_PTR(o))->items[i])
#define py_tuple_getitem(o,i) (((mp_obj_tuple_t*)MP_OBJ_TO_PTR(o))->items[i])
#define TypeError(msg) (mp_raise_TypeError(MP_ERROR_TEXT(msg)),false)
static bool py_str(mp_obj_t o){
    mp_result=mp_call_function_1(MP_OBJ_FROM_PTR(&mp_type_str),o);
    return true;
}
static int py_dict_getitem_by_str(mp_obj_t obj,const char *key){
    mp_obj_t k=MP_OBJ_NEW_QSTR(qstr_from_str(key));
    mp_map_elem_t *item=mp_map_lookup(mp_obj_dict_get_map(obj),k,MP_MAP_LOOKUP);
    if(!item)return 0;
    mp_result=item->value;return 1;
}
