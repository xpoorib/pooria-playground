/* The browser sandbox intentionally has no raw TCP sockets. POORIA's native
 * Net primitives remain declared so importing its standard module yields a
 * real, explicit unsupported-capability error rather than a link gap. */
#include "net.h"
#include <stdio.h>
#include <stdlib.h>

static int unavailable(char *err, size_t size) {
  if (err && size) snprintf(err, size, "raw TCP sockets are unavailable in the browser sandbox");
  return -1;
}
int por_tcp_listen(const char *host, int port, int backlog, char *err, size_t size) {
  (void)host; (void)port; (void)backlog; return unavailable(err, size);
}
int por_tcp_connect(const char *host, int port, int timeout, char *err, size_t size) {
  (void)host; (void)port; (void)timeout; return unavailable(err, size);
}
int por_tcp_accept(int handle, int timeout, char *err, size_t size) {
  (void)handle; (void)timeout; return unavailable(err, size);
}
long por_tcp_send(int handle, const char *data, size_t length, char *err, size_t size) {
  (void)handle; (void)data; (void)length; unavailable(err, size); return -1;
}
char *por_tcp_recv(int handle, size_t max, int timeout, size_t *out_len,
                   char *err, size_t size) {
  (void)handle; (void)max; (void)timeout; if (out_len) *out_len = 0;
  unavailable(err, size); return NULL;
}
int por_tcp_close(int handle, char *err, size_t size) {
  (void)handle; return unavailable(err, size);
}
int por_tcp_set_timeout(int handle, int timeout, char *err, size_t size) {
  (void)handle; (void)timeout; return unavailable(err, size);
}
int por_tcp_local_port(int handle, char *err, size_t size) {
  (void)handle; return unavailable(err, size);
}
