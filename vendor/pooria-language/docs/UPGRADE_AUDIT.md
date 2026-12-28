# POORIA — Engineering Audit (Full Engineering Upgrade plan, Phase 1)

Date: 2026-12-13. Branch: `arena/e7904d41-pooria-language`.
Method: full rebuild, complete test suite, direct source inspection of
the compiler front end (`sema.c`, `type.c`), runtime (`vm.c`, `value.c`,
`natives.c`), stdlib (`lib/*.pooria`), tooling and docs — plus targeted
probe programs that exercise each suspicion end-to-end. Every finding
below was reproduced against the code before it is claimed; nothing is
taken from documentation alone.

## 1. Confirmed bugs found and FIXED in this milestone

| # | Finding | Evidence (before the fix) | Fix |
|---|---|---|---|
| B1 | Mutable collections were **covariant**: `List[Int] → List[Num]`, `Map[Text, Int] → Map[Text, Num]`, `List[Any] → List[Int]` all compiled | `let ii as List[Any] be ints.` accepted; reverse directions correctly rejected (asymmetric = unsound) | Assignability (spec §5.3) makes `List`/`Map` **invariant**: element/key/value types must be mutually assignable |
| B2 | `Collections.push`/`insert` never checked the value: a `Text` stored in a `List[Int]` and read back as `Int` ran clean (exit 0, no diagnostic) | full type-confusion probe: push "boom" into `List[Int]`, read as Int → printed, rc=0 | `sig_check_call` checks the value argument against the caller's element type for `push`/`insert` (`element of 'push': expected Int, got Text`) |
| B3 | `Any` flowed into concrete positions: `let i as Int be a.` (`a: Any` holding Text) compiled; failure only at first use | `fault: cannot add Text and Int` at runtime, rc=1 | Concrete positions use strict assignability (no `Any` downflow); explicit conversions added as `Conversion.expect_*` (spec §12.7) |
| B4 | `Map[Num, …]` annotations and `Num` literal keys compiled, then faulted at runtime (`this value cannot be a map key`; `value_hash` accepts only Text/Int/Bool/Nil) | `let m be { 1.0: "one" }.` → runtime fault | Compile error: `map keys must be Text, Int, Bool or Nil` (spec §5.1) |
| B5 | Annotated empty collection literal `{}` (→ `Map[Any,Any]`) became a false rejection once invariance landed; `List[Num] ← [1, 4]` also never widened its elements (runtime `Num` natives then faulted on `Int` values) | wordcount example broke under invariance; `sqrt` on `ns[1]` faulted `must be Num` | Literal adaptation (spec §5.3): literals take the annotated type, elements widen `Int → Num`, keys never widen; nested literals adapt recursively |
| B6 | Bare `por pkg` printed an exit-2 "not available" stub although every package subcommand works | `por pkg` → stub | Prints package usage, exit 0; `por pkg <sub>` points at the top-level command |

## 2. Type-safety risks that REMAIN (documented boundaries)

1. **No generics yet** (upgrade-plan Phase 3). Until then, stdlib list
   functions take `List[Any]` parameters. An untyped parameter accepts
   any list as a *view* (documented in spec §5.3); functions that write
   through a `List[Any]` parameter must validate their own elements.
   `push`/`insert` are checked by the compiler; user code with the same
   shape gets the same check by name. Binding positions (`let`, `set`,
   `return`, fields) do **not** create aliases across element types.
2. **Dynamic calls**: a `Func`-typed value is called without signature
   checking (there is no function type with parameters yet). Type
   errors surface as runtime faults.
3. **Native `.i` unwraps** in `src/natives.c` (e.g. lines ~191, 255,
   433, 450, 515, 533, 645) were not all tag-audited this milestone;
   a wrong-typed argument reaching one is a memory-safety risk. Next
   action: audit each against the checked pattern (`~806`, sleep) and
   add tag faults.
4. `Any` remains an intentional dynamic escape hatch: safe only through
   `Conversion.expect_*` or `==`-style checks.

## 3. Missing language features (vs. the plan)

| Area | Status |
|---|---|
| Static typing, inference, records, optionals (nil rejected except `Any`), function values | present, tested |
| Generics | **missing** (plan Phase 3; `docs/DESIGN-generics.md` exists as a design input) |
| Traits/interfaces | **missing** |
| Module system (imports, exports, cycle detection) | present (`use`, compile-time resolution, cyclic import = error) |
| Package manager (manifest, lock, install/update/publish, local+remote) | present (C implementation, 218 package tests) |
| Error model (`attempt/rescue`, `Error` with `kind`/`message`, catchable faults) | present |
| Concurrency | **absent** — deliberately, until a coherent runtime/memory model exists |
| Explicit safe conversions | added this milestone (`Conversion`) |

## 4. Missing stdlib (vs. the plan)

Implemented and tested (7 modules): `Math Strings Collections Conversion
Files IO Time` (incl. binary file I/O, CSV-ish line processing via
Strings/Files, date/time map).

- **Not exposed to POORIA programs yet**: JSON (C parser exists for the
  package layer, no `JSON` module), SHA-256 (C code exists for package
  integrity, not exposed), HTTP client (C code exists for the registry
  only), UUID, hashing/crypto module, CSV module.
- **Not implemented**: TCP/UDP sockets, HTTP server, URL, TLS,
  WebSocket, database foundations (connections, queries, pooling).

## 5. Compiler / VM / tooling limits

- `por fmt`: no line wrapping; comment placement limitation (documented,
  idempotent, tested). `por lint`, `por doc`, `por dbg`, `por lsp`,
  `por clean` are announced-but-unavailable stubs (honest message) —
  plan Phases 8/10.
- No coverage measurement; fuzz = bounded smoke (7 targets × 3000
  iters); `por run` is not a sandbox; `zip_extract` end-to-end not fuzzed.
- REPL exists; no DAP debugger, no LSP yet.

## 6. Performance baseline (this sandbox, `bench/`, microseconds)

startup 2524 · compile-2000-fns 91033 · fib(26) 42499 · loop 841186 ·
floats 193452 · strings 27791 · list 63528 · map 178857 · gc 575439.
Use these as the regression reference for the plan's benchmark phase.

## 7. Test evidence for this milestone (this branch)

| Suite | Result |
|---|---|
| Build (gcc -O2, C11) | 0 warnings, 0 errors |
| Unit | **506 checks, 0 failures** |
| Package (C) | 149 checks, 0 failures |
| Integration | 49/49 |
| Package (shell) | 69/69 |
| Examples | 10/10 |
| Spec conformance (`tests/spec.sh`) | **66/66** (21 new type-safety/conversion cases) |
| Fuzz smoke | 7/7 (seed 20261213) |

Reproduce: `make && make test`.

## 8. Next actions

1. Audit native `.i` unwraps (§2.3) and add tag faults.
2. Phase 2/3 of the plan: confirmed-bug sweep continues (compiler/VM
   edge cases), then generics + traits as the foundation for safe
   stdlib growth.
3. Expose JSON/hashing through POORIA modules; then networking and DB
   foundations per plan Phases 4–6.
