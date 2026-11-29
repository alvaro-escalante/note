// Tiny Node-API addon (no node-gyp, no headers): gives an Electron window an
// empty unified NSToolbar so macOS 26 draws it with the large toolbar-window
// corner radius, like native apps. Electron has no API for this.
#import <AppKit/AppKit.h>
#include <stddef.h>
#include <stdint.h>
extern "C" {
typedef struct napi_env__* napi_env;
typedef struct napi_value__* napi_value;
typedef struct napi_callback_info__* napi_callback_info;
typedef int napi_status;
typedef napi_value (*napi_callback)(napi_env, napi_callback_info);
napi_status napi_get_cb_info(napi_env, napi_callback_info, size_t*, napi_value*, napi_value*, void**);
napi_status napi_get_buffer_info(napi_env, napi_value, void**, size_t*);
napi_status napi_create_function(napi_env, const char*, size_t, napi_callback, void*, napi_value*);
napi_status napi_set_named_property(napi_env, napi_value, const char*, napi_value);
napi_status napi_get_boolean(napi_env, bool, napi_value*);
}
static napi_value useToolbarCorners(napi_env env, napi_callback_info info) {
  size_t argc = 1; napi_value argv[1]; void* data = nullptr; size_t length = 0;
  bool ok = false;
  if (napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr) == 0 && argc == 1 &&
      napi_get_buffer_info(env, argv[0], &data, &length) == 0 && length >= sizeof(void*)) {
    NSView* view = (__bridge NSView*)(*(void**)data);
    NSWindow* window = view.window;
    if (window) {
      if (!window.toolbar) {
        NSToolbar* toolbar = [[NSToolbar alloc] initWithIdentifier:@"note.corners"];
        toolbar.showsBaselineSeparator = NO;
        window.toolbar = toolbar;
      }
      window.toolbarStyle = NSWindowToolbarStyleUnified;
      ok = true;
    }
  }
  napi_value result; napi_get_boolean(env, ok, &result); return result;
}
extern "C" __attribute__((visibility("default"))) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  napi_value fn;
  napi_create_function(env, "useToolbarCorners", SIZE_MAX, useToolbarCorners, nullptr, &fn);
  napi_set_named_property(env, exports, "useToolbarCorners", fn);
  return exports;
}
