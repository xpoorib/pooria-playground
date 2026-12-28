# POORIA Web framework (`lib/Web.pooria`, spec §12.12)

An HTTP/1.1 server framework over `Net`. Development-grade: correct
for local services and demos; not a hardened edge server.

```pooria
use Web.

let app be Web.app().

Web.get(app, "/hello/:name", function(req as Request) as Map[Any, Any]
  return Web.json(200, {"hello": req.params["name"]}).
end).

Web.serve(app, "127.0.0.1", 8080).   # 0 = ephemeral, prints the port
```

## Routing

- `Web.get/post/put/del(app, path, handler)` — handlers take the
  `Request` and return a response map.
- **`:name` segments** become `req.params["name"]` (a `Map[Text,Text]`).
- Registration order decides conflicts: an earlier route wins.
  An exact **method** match wins over a path-only match; a path match
  with the wrong method returns **405** with an `Allow` header.
- Unknown paths fall through to `Web.static` (if mounted) then a
  plain-text 404.

## Requests and responses

```pooria
req.method, req.path        # "GET", "/hello/world"
req.query                   # parsed query map
req.params                  # :name captures
req.headers                 # lower-cased header names
req.body                    # Text body (already read)
```

Build responses with helpers — they always return the response map:

| helper | result |
|---|---|
| `Web.text(s, status?)` | `text/plain; charset=utf-8` |
| `Web.json(v, status?)` | `application/json`, `JSON.stringify(v)` |
| `Web.html(s, status?)` | `text/html` |
| `Web.redirect(loc, status=302)` | `Location` header |
| `Web.no_content()` | 204 with an **empty** body (required by HTTP) |
| `Web.static(path)` | `application/octet-stream` (name → Content-Type) |
| `Web.response(status, body)` | low-level constructor |
| `Web.add_header(r, name, value)` | copy with one header |

## Middleware

```pooria
Web.middleware(app, function(req, next) as Map[Any, Any]
  # runs outermost-first; call next(req) to continue
  let out be Conversion.expect_map(next(req)).
  return Web.add_header(out, "x-powered-by", "POORIA").
end).
```

Order matters: the **first** registered middleware is outermost —
register error mappers first (see `API.errors()` in `docs/API.md`).
The chain ends at the matched handler.

## Limits (enforced while reading a request)

| limit | value | response |
|---|---|---|
| request line + headers | 16 KB | 431 |
| body | 1 MB | 413 |
| time to receive the request | 5 s | 408 |

## Caveats (spec §12.12)

- HTTP/1.1 only: no TLS, no HTTP/2, no chunked request bodies, no
  keep-alive (connection: close).
- `Web.serve` is single-threaded, one connection at a time.
- CORS: `Web.cors("*")` as a middleware; no origin allowlist logic.

## Evidence

- spec §12.12 cases (`tests/spec.sh`)
- `web-live-roundtrip` in `tests/integration.sh` (background
  server on an ephemeral port + real `HTTP` client assertions)
- `examples/framework-readiness/` (PoC), `examples/api-readiness/`
  (full stack)
