# Networking (stdlib)

**Status: Implemented** (TCP + HTTP client). Spec:
`docs/language-spec.md` §12.9. Implementation: `lib/Net.pooria`,
`lib/HTTP.pooria`, `src/net.c`, `src/http.c`, natives in
`src/natives.c`. Trust boundaries: root `SECURITY.md`.

## TCP API

```pooria
use Net.

Net.tcp_listen(host, port, backlog) -> Int        # port 0 = pick ephemeral
Net.tcp_local_port(sock) -> Int
Net.tcp_connect(host, port, timeout_ms) -> Int
Net.tcp_accept(server, timeout_ms) -> Int
Net.tcp_send(sock, data) -> Int                   # bytes accepted
Net.tcp_recv(sock, max_bytes, timeout_ms) -> Text # "" = peer closed
Net.tcp_set_timeout(sock, timeout_ms) -> Bool
Net.tcp_close(sock) -> Bool
```

- All calls are **blocking** with millisecond timeouts;
  `timeout_ms <= 0` means wait forever. Timeouts return the
  documented empty result (`tcp_accept`/`tcp_connect` → `-1`,
  `tcp_recv` → `""`), never UB.
- Handles are validated (`sock_valid`, `FD_SETSIZE` bounds);
  invalid handles raise a catchable fault of kind `"net"`.
- Loopback echo with timeouts is covered by unit `test_net_tcp` and
  integration `net-loopback`.

## HTTP API

```pooria
use HTTP.

HTTP.get(url) -> Map[Any, Any]
HTTP.post(url, body) -> Map[Any, Any]
HTTP.put(url, body) / HTTP.delete(url) -> Map[Any, Any]
HTTP.http_request(method, url, headers, body, timeout_ms) -> Map[Any, Any]
```

Response map shape: `status` (Int), `body` (Text), `headers`
(Map with **lowercased** names). `timeout_ms <= 0` selects the
default (30 s).

### Transport rules (enforced, tested)

- **Scheme allow-list**: only `http://`, `https://`, `file://` —
  anything else fails with
  `unsupported URL scheme in '<url>' (allowed: http://, https://, file://)`.
- **No shell**: the underlying `curl` is executed as an argv array
  built in `src/http.c` — URLs, headers, and bodies cannot inject
  shell syntax. Redirects are followed (`--location`), time-bounded
  (`--max-time`), and size-bounded (`--max-filesize`).
- **`file://`** reads the file directly (no curl), returning
  `status` 200; a missing file raises a catchable `"http"` fault.
- Unit `test_http_client` covers file:// success, scheme rejection,
  and header/status parsing; integration `http-file` and
  `http-scheme` pin the same behaviors end-to-end.

## Coverage

- Unit: `test_net_tcp`, `test_http_client` (in the 555-check suite).
- Integration: `net-loopback`, `http-file`, `http-scheme`
  (`tests/integration.sh`, 88 checks).
- Spec: §12.9 in `tests/spec.sh`.
- CI: the same suites run on Ubuntu (GCC/Clang), Windows MSYS2, and
  macOS — networking is exercised on all three.

## Limitations

- **Blocking, sequential**: there is no async runtime
  (`docs/ASYNC_RUNTIME.md`); a POORIA server handles one connection
  at a time unless it arranges otherwise with sockets it owns.
- HTTP timeout granularity is **seconds** (ms is ceiled to whole
  seconds, minimum 1 s).
- `Content-Length` for request bodies is computed from `len()` —
  code points, byte-accurate for ASCII bodies only.
- No UDP, no DNS native (hostnames resolve through the OS inside
  `tcp_connect`/curl), no TLS configuration surface (curl defaults),
  no cookie jar, no streaming request/response bodies (bodies are
  whole strings).
- Header names are lowercased; duplicate response headers collapse
  per the parser's last-value rule.

## Example

```pooria
use Net.
let server be Net.tcp_listen("127.0.0.1", 0, 8).
let port be Net.tcp_local_port(server).
let client be Net.tcp_connect("127.0.0.1", port, 1000).
let conn be Net.tcp_accept(server, 1000).
Net.tcp_send(conn, "ping").
let got be Net.tcp_recv(client, 16, 1000).
print(got).
Net.tcp_close(client).
Net.tcp_close(conn).
Net.tcp_close(server).
```
