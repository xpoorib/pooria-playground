/* Deliberately unsupported host capabilities for browser builds. The core
 * compiler and VM stay upstream; these symbols only satisfy the host API
 * hooks for packages/networking, which are outside an offline playground. */
#include "pkgman.h"
#include "http.h"
#include <string.h>
#include <stdio.h>

FILE *por_browser_tmpfile(void) {
  /* A guest's WASI filesystem is created afresh per invocation. */
  return fopen("pooria-json-tmpfile", "w+b");
}
#ifdef __wasi__
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
static unsigned browser_temp_seq;
int mkstemp(char *template_path) {
  size_t length = strlen(template_path);
  if (length < 6 || memcmp(template_path + length - 6, "XXXXXX", 6) != 0) {
    errno = EINVAL;
    return -1;
  }
  for (unsigned attempt = 0; attempt < 128; attempt++) {
    unsigned value = ++browser_temp_seq ^ 0x5a17u;
    for (int i = 0; i < 6; i++) {
      template_path[length - 1 - (size_t)i] = "0123456789abcdefghijklmnopqrstuvwxyz"[value % 36];
      value = value / 36 + 17u * (unsigned)(i + 1);
    }
    int fd = open(template_path, O_CREAT | O_EXCL | O_RDWR, 0600);
    if (fd >= 0 || errno != EEXIST) return fd;
  }
  errno = EEXIST;
  return -1;
}
#endif

char *pkg_module_source(const char *name, const char *from_dir,
                        char **out_key, char **out_src_name) {
  (void)name; (void)from_dir;
  if (out_key) *out_key = NULL;
  if (out_src_name) *out_src_name = NULL;
  return NULL;
}

int http_is_local(const char *url) { (void)url; return 0; }
const char *http_local_path(const char *url) { return url; }
int http_curl_available(void) { return 0; }
int http_fetch(const char *url, const char *dest_path, const HttpOpts *opts,
               char *err, size_t errsz) {
  (void)url; (void)dest_path; (void)opts;
  if (err && errsz) snprintf(err, errsz, "network access is unavailable in the offline browser runtime");
  return -1;
}
int http_fetch_mem(const char *url, uint8_t **out, size_t *out_len,
                   const HttpOpts *opts, char *err, size_t errsz) {
  (void)url; (void)opts; if (out) *out = NULL; if (out_len) *out_len = 0;
  if (err && errsz) snprintf(err, errsz, "network access is unavailable in the offline browser runtime");
  return -1;
}
int http_request_mem(const char *method, const char *url,
                     const char *const *headers, int nheaders,
                     const char *body, size_t body_len, const HttpOpts *opts,
                     int *out_status, char **out_hdrs, uint8_t **out,
                     size_t *out_len, char *err, size_t errsz) {
  (void)method; (void)url; (void)headers; (void)nheaders; (void)body;
  (void)body_len; (void)opts;
  if (out_status) *out_status = 0;
  if (out_hdrs) *out_hdrs = NULL;
  if (out) *out = NULL;
  if (out_len) *out_len = 0;
  if (err && errsz) snprintf(err, errsz, "network access is unavailable in the offline browser runtime");
  return -1;
}
