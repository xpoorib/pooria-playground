# Getting started with POORIA

## Build

```sh
git clone https://github.com/xpoorib/pooria-language
cd pooria-language
make              # builds ./por with a C11 compiler (gcc/clang)
make test         # full suite: unit, pkg, integration, package, examples, spec
```

Binary: `./por` in the repo root. There is no other runtime — the
compiler, VM, standard library and package tools are all in this
repository.

## Hello world

Save as `hello.pooria`:

```pooria
print("hello, POORIA").
```

```sh
./por run hello.pooria      # compile and execute
./por check hello.pooria    # parse + analyze only
./por repl               # interactive REPL
```

## The syntax in 30 seconds

- **Statements end with `.`** — including `end.` only where a
  function expression closes; block ends are bare `end`.
- **Blocks**: `if … then … else if … else … end`,
  `while … do … end`, `for x in xs do … end`,
  `for i from 1 to n do … end`.
- **Bindings**: `let x be 1.` (mutable, `set x to 2.`),
  `fix y be 1.` (immutable). No `=` operator, no `var`.
- **Functions**: `function add(a as Int, b as Int) as Int … end`,
  anonymous `function(x as Int) as Int … end.` in expression
  position (that one closes with `end.`).
- **Types**: `Int` (64-bit), `Num`, `Bool`, `Text`, `List[T]`,
  `Map[K, V]`, records `type Point { x as Int, y as Int }`,
  generics `type Box[T] { v as T }`, `Func`, `Any`, `Error`.
- **Errors**: `raise "message".` and `attempt … rescue e as Error …
  end`. The prelude is exactly seven names: `print input len type_of
  to_text to_int to_num`.
- **Standard library**: `use Strings.` then `Strings.length(s)` —
  15 modules (see below).

## The standard library

| module | what it gives you |
|---|---|
| `IO`, `Files` | console, text files, directories, env, **advisory locks** |
| `Strings`, `Collections`, `Conversion` | text, lists/maps, type bridges |
| `Math`, `Time` | numeric helpers, clocks, dates |
| `JSON` | parse/stringify with strict errors |
| `Binary`, `Encoding`, `Net` | byte buffers, base64/hex, TCP client/server |
| `HTTP` | HTTP/1.1 client (GET/POST/PUT/DELETE, JSON helpers) |
| **`Web`** | HTTP **server**: routing, middleware, static files |
| **`API`** | JSON REST envelopes, validation, error mapping |
| **`DB`** | persistent key-value **database**: pages, index, WAL, transactions |

The last three are the application stack — a whole web service runs
in POORIA alone:

```sh
por run examples/api-readiness/server.pooria    # JSON CRUD API
# listening on http://127.0.0.1:<port>
```

## Where to go next

- **Language definition**: `docs/language-spec.md`
- **Web framework**: `docs/FRAMEWORK.md`
- **REST layer**: `docs/API.md`
- **Database**: `docs/DATABASE.md`
- **Working examples**: `examples/` (fizzbuzz, framework-readiness,
  database-readiness, api-readiness)
- **Commands**: `./por --help`

## Honest scope

POORIA is pre-1.0 (`por --version` → `pooria 0.1.0`), with no
published releases. The stack guides document real, test-covered
behaviour; each also lists what is *not* there yet (TLS, auth,
queries, …). Test evidence lives in `docs/STATUS.md`.
