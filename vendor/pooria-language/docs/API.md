# POORIA REST API layer (`lib/API.pooria`, spec §12.13)

JSON envelopes and validation on top of the Web framework. Every
response is an **envelope**:

```json
{"ok": true,  "data": …}                       // success
{"ok": false, "error": {"code": "…", "message": "…"}}   // failure
```

## The one line that makes it work

```pooria
use Web.
use API.

let app be Web.app().

# FIRST middleware = OUTERMOST: it converts raised errors into
# envelopes instead of crashing the connection.
Web.middleware(app, API.errors()).
```

`API.errors()` maps:

| raised error | response |
|---|---|
| kind `json` (JSON.parse faults) | 400 `{"code":"bad_request","message":"invalid JSON body: …"}` |
| message starting `"API: "` | 400 with the message minus the prefix |
| anything else | re-raised → Web turns it into a plain 500 (the server survives) |

## Envelope helpers

| helper | returns |
|---|---|
| `API.ok(data)` | 200 + `data` |
| `API.created(data)` | 201 + `data` |
| `API.no_content()` | 204, **empty body** |
| `API.bad_request(msg)` / `API.not_found(msg)` / `API.server_error(msg)` | 400 / 404 / 500 error envelopes |

## Body validation

```pooria
let obj be API.body_object(req).          // {} on empty body; raises kind `json` on garbage
let miss be API.missing_fields(obj, ["name", "price"]).
if len(miss) > 0 then
  return API.bad_request("missing fields: " + Strings.join(miss, ",")).
end
# obj["name"] is Any → Conversion.expect_text(obj["name"]) when you need Text
```

- `API.body_json(req)` (any JSON), `API.body_array(req)`.
- `API.require(obj, fields)` raises `"API: missing fields: …"`
  (one-liner if you don't need the field list yourself).
- `API.path_param(req, "id")` → `req.params["id"]`.
- `API.query_int(req, "page", default)` → validated `Int`.

## Handlers return envelopes

```pooria
Web.get(app, "/api/items/:id", function(req as Request) as Map[Any, Any]
  let id as Text be API.path_param(req, "id").
  if id == "" then
    return API.not_found("no id").
  end
  return API.ok({"id": id}).
end).
```

## Caveats

- No authentication/authorization helpers — bring your own.
- Envelope shapes are a convention of this layer, not a standard.
- Validation is structural (presence, types via `Conversion.*`),
  not schema-driven.

## Evidence

- spec §12.13 cases (`tests/spec.sh`)
- full CRUD lifecycle over HTTP: `api-crud` in `tests/integration.sh`
- `examples/api-readiness/` — health/list/create/read/replace/delete
  with 400/404/500 mapping, driven end-to-end by a real client
