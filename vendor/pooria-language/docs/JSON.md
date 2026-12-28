# JSON (stdlib)

**Status: Implemented.** Spec: `docs/language-spec.md` §12.8.
Implementation: `lib/JSON.pooria` (module wrapper), JSON natives in
`src/natives.c`, parser/serializer in `src/json.c`.

## Public API

```pooria
use JSON.

JSON.parse(text as Text) as Any            # raises a catchable error on invalid input
JSON.stringify(value as Any) as Text        # compact: [1,2] / {"a":1}
JSON.stringify_pretty(value as Any) as Text # two-space indent, no trailing newline
JSON.valid(text as Text) as Bool           # parse without raising
```

Values map as: JSON object → `Map[Any, Any]`, array → `List[Any]`,
string → `Text`, number → `Int` or `Num`, `true`/`false` → `Bool`,
`null` → `nil`. Keys of parsed objects are `Text`.

## Behavior notes (verified)

- `JSON.parse("[1, 2]")` → list; `JSON.stringify` renders it as
  `[1,2]` with no trailing newline; `stringify_pretty` renders

  ```text
  [
    1,
    2
  ]
  ```

  also without a trailing newline.
- `JSON.parse("nope")` raises `JSON.parse: unexpected character
  (byte 0)` — catchable with `attempt`/`rescue`; `JSON.valid`
  returns `false` instead of raising.
- Parsed `null` becomes `nil`; `m["missing"]` on a parsed object
  yields `nil` (reads through `Any` are allowed by the type checker,
  spec §5.3/§5.5).
- Duplicate object keys: last occurrence wins.

## Coverage

- Integration: `json-core` (round-trip, escapes, `null`, non-ASCII,
  pretty form) and JSON failure-mode checks in
  `tests/integration.sh`.
- Unit: JSON native suites in `tests/unit.c` (555-check suite).
- Spec: §12.8 cases in `tests/spec.sh` (66-check suite).

## Limitations

- Whole-document parsing (no streaming/SAX); the document is
  materialized as runtime values.
- Numbers become `Int` when integral, `Num` otherwise; there is no
  arbitrary-precision numeric type.
- No schema validation — pair with `Conversion.expect_*` for typed
  narrowing (see `docs/FRAMEWORK_COMPATIBILITY.md`, capability 2).
- Non-ASCII output is emitted as raw UTF-8 (not `\uXXXX`-escaped).

## Example

```pooria
use JSON.
use Conversion.
let raw be "{\"service\": \"api\", \"port\": 8080}".
let cfg be JSON.parse(raw).
let port be Conversion.expect_int(cfg["port"]).
print(port).
```
