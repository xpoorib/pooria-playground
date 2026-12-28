# POORIA Framework Compatibility Matrix

**Baseline**: branch `arena/e7904d41-pooria-language`, commit
`54b8a1f` (tree identical to CI-green `add088a` plus documentation).
Every example below was extracted to a `.pooria` file and verified with
`por check` (and where marked ✓run, executed) against the binary built
from this tree. Status vocabulary matches
`docs/FRAMEWORK_READINESS_AUDIT.md`.

Test-coverage references: **unit** = `tests/unit.c` (555 checks),
**integration** = `tests/integration.sh` (88, run with `bash`),
**package** = `tests/package.sh` (69), **spec** = `tests/spec.sh`
(66), **examples** = `tests/examples.sh` (15), **vscode** = 89.

---

### 1. Configuration parsing (JSON) — **Implemented**

- **Public API**: `JSON.parse(text) → Any`,
  `JSON.stringify(value) → Text`, `JSON.stringify_pretty(value) →
  Text`, `JSON.valid(text) → Bool` (`lib/JSON.pooria`; natives in
  `src/natives.c`; wire format in `src/json.c`).
- **Coverage**: spec §12.8; integration `json-core`; unit JSON
  suites.
- **Limitations**: no streaming parser (whole document in memory);
  numbers round-trip as the runtime's Int/Num; duplicate keys follow
  last-wins.
- **Example** (✓run prints `8080`):

```pooria
use JSON.
use Conversion.
let raw be "{\"service\": \"api\", \"port\": 8080}".
let cfg be JSON.parse(raw).
let port be Conversion.expect_int(cfg["port"]).
print(port).
```

### 2. Typed data conversion — **Implemented**

- **Public API**: `Conversion.expect_int/expect_num/expect_text/
  expect_bool/expect_list/expect_map/expect_func` (`lib/Conversion.pooria`,
  spec §12.7) — narrowing casts that raise a catchable `error` on
  mismatch instead of coercing silently.
- **Coverage**: unit conversion suites; spec §12.7; used throughout
  the framework PoC (`examples/framework-readiness/`).
- **Limitations**: records have no `expect_record` (records are not
  castable from `Any`); narrow to the concrete runtime shape only.
- **Example** (✓run prints `3` then `hello`):

```pooria
use Conversion.
let xs be Conversion.expect_list([1, 2, 3]).
print(len(xs)).
let t be Conversion.expect_text("hello").
print(t).
```

### 3. Text processing — **Implemented**

- **Public API**: `Strings.length/slice/find/contains/replace/split/
  upper/lower/trim/starts_with/ends_with/join/reverse/capitalize/count`
  (`lib/Strings.pooria`, 14 natives; spec §12.2/§12.4).
- **Coverage**: unit string suites; integration stdlib edge cases
  (slice clamping, empty-needle `count` must not hang); spec.
- **Limitations**: indexing/slicing is by **code points** (O(n));
  `repeat` is bounded against result-size overflow; no regex.
- **Example** (✓run prints `a | b | c` then `POORIA`):

```pooria
use Strings.
let parts be Strings.split("a,b,c", ",").
let line be Strings.join(parts, " | ").
print(line).
print(Strings.upper("pooria")).
```

### 4. Collections — **Implemented**

- **Public API**: `Collections.push/pop/insert/remove_at/index_of/
  contains/keys/values/has/remove/reverse/concat/sort/sum/map_list/
  filter/reduce/any/all` (`lib/Collections.pooria`, 11 natives +
  wrappers).
- **Coverage**: unit collection suites; integration sort/map/filter
  and edge semantics; spec §5.2.
- **Limitations**: `sort` is total-order on the element type (no
  comparator argument); `map_list/filter/reduce` take `Func` and are
  not type-specialized (pre-generics); functions receive `Any`.
- **Example** (✓run prints `true` then `[1, 2, 3, 4]`):

```pooria
use Collections.
let xs as List[Int] be [3, 1, 2].
let ys be Collections.push(xs, 4).
print(Collections.contains(ys, 3)).
print(Collections.sort(ys)).
```

### 5. Records & structured types — **Implemented**

- **Public API**: `type Name { field as T, ... }`, record literals
  `Name { field: value }`, field access `r.field`, exported record
  types across `use "file".` (spec §5.4).
- **Coverage**: unit record/type suites; spec; exercised by the PoC
  (router/handler records across 11 modules).
- **Limitations**: no methods on records (free functions only); no
  casting from `Any` (see capability 2); field lists are
  comma-separated and declarations are single-line.
- **Example** (✓run prints `ada`):

```pooria
type User { id as Int, name as Text }
let u be User { id: 1, name: "ada" }.
print(u.name).
```

### 6. Errors & recovery — **Implemented**

- **Public API**: `attempt … rescue e as Error … end`, `e.message`,
  catchable native faults (spec §8, §12).
- **Coverage**: unit error suites; integration fault-message checks
  (e.g. `list_remove_at` bounds, `str_repeat` size, `read_file`
  missing path); hardening suite for stack faults.
- **Limitations**: no error subtyping/stack traces beyond the raise
  site; `end` after `rescue` is bare (no trailing `.`).
- **Example** (✓run prints `caught: division by zero`):

```pooria
attempt
  let d be 1 / 0.
  print(d).
rescue e as Error
  print("caught: " + e.message).
end
```

### 7. Closures & callbacks — **Implemented**

- **Public API**: first-class functions, anonymous
  `function(params) … end` expressions, capture-by-reference
  closures; higher-order stdlib (`map_list`, `filter`, `reduce`,
  `any`, `all`); `Func` values in lists/maps/records.
- **Coverage**: unit closure suites (`test_sema_closures`) and
  runtime hardening (capture-count mismatches rejected at image
  level); PoC middleware pipeline.
- **Limitations**: no partial application/currying; recursion through
  captured locals follows the documented upvalue rules (init protos
  may not capture — enforced).
- **Example** (✓run prints `1` then `2`):

```pooria
function counter() as Func
  let n be 0.
  return function() as Int
    set n to n + 1.
    return n.
  end.
end
let next be counter().
print(next()).
print(next()).
```

### 8. Filesystem I/O — **Implemented**

- **Public API**: `Files.read/write/append/exists/remove/mkdir/
  is_file/is_dir/list/read_lines/size/mtime/copy/move/rmdir/
  remove_all/join/normalize/temp_file/temp_dir/cwd/is_symlink`
  (`lib/Files.pooria`, 23 natives; `src/fs.c`; spec §12.5).
- **Coverage**: unit `test_fs_io_safety`, `test_fs_normalize`
  (including the Windows NUL fix `ef6601c`); integration
  files-expansion, atomic-fmt, symlink-refusal checks.
- **Limitations**: text-oriented (no binary blob type); `mtime` is
  whole seconds; walks refuse symlinks; atomic replace is
  same-directory `mkstemp` + `rename`.
- **Example** (✓run prints `true` then `hello`):

```pooria
use Files.
let p be Files.join(Files.temp_dir(), "demo.txt").
Files.write(p, "hello").
print(Files.exists(p)).
print(Files.read(p)).
Files.remove(p).
```

### 9. Environment & process exit — **Implemented**

- **Public API**: `Files.env(name)`, `Files.env_or(name, fallback)`,
  `Files.set_env(name, value)` (`fs_env_get/set`); `IO.line()`,
  `IO.die(msg)` / `IO.exit(code)` (`lib/IO.pooria`).
- **Coverage**: unit env set/get; integration env-prefix checks;
  PoC config precedence (defaults < file < env).
- **Limitations**: no argv access beyond the script path; no working-
  directory change native (use `Files.cwd` + absolute paths);
  environment changes affect the current process only.
- **Example** (✓run prints `/home/user`):

```pooria
use Files.
use IO.
let home be Files.env_or("HOME", "unknown").
print(home).
if home == "unknown" then
  IO.die("HOME not set").
end
```

### 10. Time — **Implemented**

- **Public API**: `Time.now()` (epoch s), `Time.clock()` (monotonic
  Num), `Time.elapsed(start)`, `Time.sleep(ms)`, `Time.date()`
  (`lib/Time.pooria`, spec §12.6).
- **Coverage**: unit time suites (elapsed ≥ 0); integration sleep
  timing; PoC access log.
- **Limitations**: `date()` returns a Map (no timezone database —
  UTC-ish fields from the C library); `sleep` is blocking (there is
  no scheduler — see capability 18 in the readiness audit).
- **Example** (✓run prints `true`):

```pooria
use Time.
let t0 be Time.clock().
Time.sleep(1).
let dt be Time.elapsed(t0).
print(dt >= 0.0).
```

### 11. TCP networking — **Implemented**

- **Public API**: `Net.tcp_listen/connect/accept/send/recv/close/
  set_timeout/local_port` (`lib/Net.pooria`; `src/net.c`; spec §12.9).
- **Coverage**: unit `test_net_tcp` (loopback echo with timeouts);
  integration net-loopback; handle validation (`sock_valid`,
  `FD_SETSIZE` bounds) regression-tested (unit 542→555 arc).
- **Limitations**: **blocking** calls with millisecond timeouts
  (≤0 = infinite); no UDP/DNS; a POORIA program cannot spawn
  processes, so concurrency is sequential (framework servers accept
  one connection at a time unless arranged otherwise); kind `"net"`
  faults on bad handles.
- **Example** (✓run prints `ping`):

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

### 12. HTTP client — **Implemented**

- **Public API**: `HTTP.get/post/put/delete(url[, body])` and
  `HTTP.http_request(method, url, headers, body, timeout_ms)` →
  `Map { status: Int, body: Text, headers: Map }` (`lib/HTTP.pooria`;
  `src/http.c`; spec §12.9).
- **Coverage**: unit `test_http_client` (file:// and scheme
  rejection); integration http-file/http-scheme; scheme allow-list
  tested (`http`, `https`, `file` only).
- **Limitations**: timeout granularity is seconds (0 → 30 s);
  redirects are followed; `Content-Length` is `len()` (code points —
  ASCII-accurate); headers returned lowercased; built as a curl argv
  (never a shell) — see `SECURITY.md`.
- **Example** (✓check; run requires the file to exist — `file://` is
  read directly, no network):

```pooria
use HTTP.
let res be HTTP.get("file:///tmp/compat-e12.json").
print(res["status"]).
```

### 13. Module composition (multi-file programs) — **Implemented**

- **Public API**: `use "relative/path".` (`.pooria` optional; top-level
  runs once; import cycles are errors; qualified access
  `module_name.symbol`; record types export) — spec §6.
- **Coverage**: unit module suites; integration import checks
  (parent paths, `.pooria` fallback, cycle rejection); PoC
  `por check` → OK (11 modules, 96 protos).
- **Limitations**: bare-name imports are not confined to the project
  tree (F-9 — `SECURITY.md`); single-line function signatures;
  no visibility modifiers (all top-level bindings are importable).
- **Example** (✓check: 2 modules; ✓run prints `ok`) — two files:

`router.pooria`
```pooria
function match(path as Text) as Text
  if path == "/health" then
    return "ok".
  end
  return "miss".
end
```

`app.pooria`
```pooria
use "router".
print(router.match("/health")).
```

### 14. Testing — **Implemented**

- **Public API**: `por test [file|dir]` discovers `*_test.pooria`,
  supports `-v` and `--json`, exits 0/1/2; prelude `assert(cond,
  msg)` (kind `assertion`); `por fmt`, `por lint`, `por doc`,
  `por clean` for the feedback loop (spec §10, §11).
- **Coverage**: the six in-repo suites (554→555 unit checks, 88
  integration, 69 package, 66 spec, 15 examples, 149 pkg) all run
  through these mechanisms; CI enforces them on three platforms.
- **Limitations**: no per-test fixtures/harness beyond `assert`;
  no coverage reporting; `por lint` checks one file at a time.
- **Example** (✓check; ✓run — `assert` passes):

```pooria
use Math.
assert(Math.abs(-2) == 2, "abs").
assert(Math.max(1, 2) == 2, "max").
```

### 15. Math & numerics — **Implemented**

- **Public API**: `Math.abs/min/max/clamp/sign` plus `sqrt/sin/cos/
  tan/exp/log/pow/atan2/floor/ceil/round/trunc` and integer `iabs`
  (`lib/Math.pooria`, 16 natives; spec §5.7 numeric semantics).
- **Coverage**: unit math suites (edge semantics: truncation toward
  zero, `%` follows dividend, div-by-zero faults); spec §5.7 cases.
- **Limitations**: no bignum (64-bit Int; overflow raises checked
  faults); `Num` is double-precision; no constants module beyond
  what the natives expose.
- **Example** (✓run prints `4.0`, `10.0`, `3`):

```pooria
use Math.
print(Math.sqrt(16.0)).
print(Math.clamp(12, 0, 10)).
print(Math.round(2.6)).
```

---

## Tooling appendix (not counted among the 15)

```sh
por check app.pooria        # multi-module typecheck (11 modules OK on the PoC)
por fmt --check src/     # canonical formatting, fmt∘fmt == fmt
por lint src/            # diagnostics + whitespace + fmt drift (exit 0/1/2)
por doc src/ -o API.md   # signature-level Markdown
por clean build/         # removes *.pbc only, never sources
por test                 # *_test.pooria discovery, -v, --json
por build app.pooria        # atomic .pbc emit (POBC v1)
por pkg …                # manifest/semver/lockfile flow (69 checks)
```

`por dbg` and `por lsp` are honest stubs (exit 2 with an
explanation); the LSP is the VS Code TypeScript server. See
`docs/FRAMEWORK_READINESS_AUDIT.md` for the full 32-row status
table and `SECURITY.md` for the trust boundaries that apply to every
capability above.
