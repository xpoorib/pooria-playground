# Security Policy — POORIA

This document describes the threat model, the security properties the
implementation actually enforces (with evidence), and the properties it
explicitly does **not** claim. It is maintained alongside the code;
claims here are only made where a test or CI check demonstrates them.

## Reporting a vulnerability

Report security issues privately through GitHub Security Advisories on
this repository (Security → Report a vulnerability), or contact the
repository owner directly if that is unavailable. Do not open a public
issue for exploitable vulnerabilities. Please include the affected
component, a reproduction, and the impact you believe it has.

## Scope and assets

POORIA is a small language toolchain: compiler, bytecode VM, standard
library, package manager, CLI (`por`), and a VS Code extension. Assets
we protect:

1. **Host integrity** — executing or inspecting untrusted POORIA
   programs, packages, or archives must not corrupt files outside the
   locations the user explicitly targeted, nor spawn processes.
2. **Memory safety of the toolchain itself** — malformed input
   (source, bytecode, archives, JSON, network responses) must produce
   a controlled error, never out-of-bounds access or a crash.
3. **Transport and artifact integrity** — network fetches are confined
   to explicit URL schemes, bounded in time and size; package
   artifacts are pinned by hash in the lockfile.
4. **User data** — no credentials are read from the environment, stored
   on disk, or embedded in URLs by the toolchain.

Adversaries considered: a malicious `.pooria` source file, a malicious
package/archive, a hostile or compromised registry/HTTP endpoint, and
fuzzed/mutated inputs. The user running `por` is trusted (it is a
local developer tool, not a multi-tenant service).

## Enforced properties (with evidence)

### Runtime and bytecode

- Every bytecode file is validated before execution: magic (`POBC`),
  version, and structural checks (`src/bc.c`, `src/cli.c` pbc guards;
  spec §9). Invalid images are rejected with a diagnostic, never run.
- The VM raises controlled faults for hostile programs: operand stack
  overflow/underflow, deep recursion, oversized frames
  (`src/vm.c:vm_raise_msg`, kind `fault`). Hardening tests
  `test_runtime_hardening` in `tests/unit.c` cover closure-capture
  mismatches, illegal module-init captures, nested-huge-frame bombs,
  GC accounting/rooting, and non-terminating map probes — all must
  fail gracefully, not crash.
- The toolchain is compiled and tested with ASan, UBSan, and leak
  detection in CI (workflow `ASan/UBSan + leak detection (Ubuntu)`),
  plus a libFuzzer smoke target over grammar/bytecode/archive inputs
  (`fuzz/`, workflow `libFuzzer smoke`).

### Filesystem

- Writes that replace existing files go through `fs_write_file_atomic`
  (`src/fs.c`): same-directory `mkstemp` template, `fsync`, `rename`,
  with unlink-on-failure — no partially written sources. The
  `_WIN32` path terminates its scratch buffer explicitly (fixed in
  `ef6601c`).
- Walk-based tools refuse to follow symlinks (`por fmt`, `por clean`,
  `por test` directory walks — `src/cli.c`; tested for fmt and test
  via `fmt-refuse-symlink-dir`, `test-symlink-walk`,
  `fmt-atomic-readonly` in `tests/integration.sh`).
- Temporary directories are created mode `0700`
  (`fs_temp_dir`, `pooria-tmp-<pid>-<seq>`).
- `por clean` removes only `*.pbc` artifacts, never sources.

### Archives (ZIP)

`src/zip.c` rejects, before any extraction: path traversal (`..`
components), absolute paths, Windows drive letters, UNC prefixes,
symlink entries, duplicate names (shadowing), integer-overflow sizes,
CRC mismatches on read and on extraction, and decompression bombs
(size caps). Header and central-directory records must agree.
Covered by `tests/package.sh` (69 checks) and the package suite.

### Networking and HTTP

- `http_request_mem` (`src/http.c`) enforces a scheme allow-list:
  `http://`, `https://`, `file://` only — anything else fails with an
  explicit error (`unsupported URL scheme ...`).
- The underlying `curl` invocation is built as an **argv array, never
  a shell command line** — no shell metacharacter injection from URLs,
  headers, or bodies. Timeouts (`--max-time`), redirect following
  (`--location`), and a response size cap (`--max-filesize`) are
  always set.
- Response headers are lowercased and parsed defensively; body and
  status are returned as data, never interpreted as commands.
- TCP natives (`src/net.c`) validate handles (`sock_valid`,
  `FD_SETSIZE` bounds) and bound timeouts; invalid handles fail with
  kind `net`, not UB.

### Packages and supply chain

- The lockfile records a **SHA-256 hash per package**
  (`src/lockfile.c`); resolution and install verify it before use.
- Registry/URL handling never interpolates into a shell.
- There is **no publisher signing scheme yet** — integrity rests on
  transport security plus lockfile hashes (see Limitations).

### Language-level guarantees

- The type system rejects unsafe coercions before execution
  (`type_assignable` in `src/type.c`, spec §5.3/§5.5); dynamic
  operations that cannot be proven safe raise catchable faults rather
  than corrupting memory.
- POORIA has **no process-execution native**: a POORIA program cannot
  spawn subprocesses, which removes a whole class of injection
  payloads. Filesystem and network access are available to programs
  (see Limitations).

## Limitations — explicitly NOT claimed

- **`por run` is not a sandbox.** Programs execute with the invoking
  user's privileges and may read/write files and open sockets through
  the provided natives. Run untrusted code in an OS-level sandbox
  (container, VM, restricted account).
- **Bare-name imports are not confined** (audit finding F-9,
  deferred by design): quoted multi-file imports resolve relative to
  the importing file, but the bare-name search path can reach beyond
  the project tree. Do not treat import resolution as a trust
  boundary.
- **Package signing**: hashes in the lockfile detect tampering after
  first trust; they do not authenticate a publisher. A compromised
  registry serving a new version plus updated hashes is within the
  attacker's capability until a signing scheme exists.
- **`zip_extract` to disk is not covered by end-to-end fuzzing**
  (in-memory extraction and validation paths are); the on-disk path is
  covered by deterministic tests only.
- **HTTP timeouts are second-granularity** (minimum 1s, default 30s),
  and `Content-Length` is computed from `len()` (code points), which
  is byte-accurate for ASCII bodies only.
- **Fuzzing is bounded smoke**, not continuous coverage-guided
  fuzzing; there is no coverage tooling in the repository.
- **Known type-system residual**: before generics, a `List[Any]`
  parameter view can retain residual poisoning on writes
  (documented in `docs/UPGRADE_AUDIT.md`); the regression tests pin
  the current, non-weakening behavior.
- **UDP and DNS are not implemented**; only TCP and HTTP clients.

## Platform support

Security-relevant platform claims follow the compatibility policy
(spec §13): a platform is supported only where CI demonstrates it —
Ubuntu (GCC and Clang), Windows (MSYS2 UCRT64), and macOS, each
running the full unit/integration/package/spec/example suites plus
ASan/UBSan/leaks and the fuzz smoke. MSVC is unsupported.

## Verifying these claims

```sh
make test        # unit, pkg, integration, package, examples, spec, fuzz
make test-asan   # ASan + UBSan, leak detection on
bash tests/integration.sh   # note: bash, not sh (dash printf differs)
```

CI on the open pull request runs the same suites on all three
platform families on every push. Historical audits
(`docs/ENGINEERING_AUDIT.md`, `docs/FINAL_ENGINEERING_AUDIT.md`,
`docs/UPGRADE_AUDIT.md`) record findings and their dispositions;
where an audit and this file disagree, this file reflects the current
code.
