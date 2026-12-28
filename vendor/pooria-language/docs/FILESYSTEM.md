# Filesystem (stdlib)

**Status: Implemented.** Spec: `docs/language-spec.md` §12.5.
Implementation: `lib/Files.pooria` (23 natives + wrappers), `src/fs.c`,
env helpers in `src/natives.c`.

## Public API

```pooria
use Files.

# text I/O
Files.read(path) / Files.write(path, data) / Files.append(path, data)
Files.read_lines(path) -> List[Any]

# inspection
Files.exists(path) / Files.is_file(path) / Files.is_dir(path)
Files.is_symlink(path) / Files.size(path) / Files.mtime(path) -> Int (epoch s)
Files.list(path) -> List[Any]               # names, one level

# mutation
Files.remove(path) / Files.mkdir(path) / Files.rmdir(path)       # rmdir: empty dirs only
Files.remove_all(path)                     # recursive; refuses to follow symlinks
Files.copy(src, dest) / Files.move(src, dest)

# paths & environment
Files.join(a, b) / Files.normalize(path) / Files.cwd()
Files.temp_file() / Files.temp_dir()
Files.env(name) / Files.env_or(name, fallback) / Files.set_env(name, value)
```

`Files.normalize` is purely lexical: it collapses `.`/`//`, resolves
`..` against prior components (never escaping a rooted path), maps
`\` to `/` on Windows, and leaves leading `..` on relative paths
intact.

## Guarantees (tested)

- **Atomic replace**: `Files.write` to an existing file goes through
  `fs_write_file_atomic` — same-directory `mkstemp` template, full
  write, `fsync`, `rename`, unlink on any failure. A failed write
  leaves the original file byte-identical (integration
  `fmt-atomic-readonly`).
- **Symlink safety**: directory walks in `por fmt`, `por test`, and
  `por clean` skip symlinks rather than following them
  (`test-symlink-walk`, `fmt-refuse-symlink-dir`).
- **Temp paths**: `Files.temp_dir()` creates `pooria-tmp-<pid>-<seq>`
  with mode `0700` under `$TMPDIR`/`$TEMP`/`$TMP` (else cwd);
  `Files.temp_file()` is a same-rule `mkstemp` path. Both return
  paths the caller owns and may remove.
- **`Files.remove_all`** never traverses a symlinked directory
  (lstat check before recursion).
- **Faults** are catchable (`kind "fs"`): missing paths for
  `read`/`size`/`mtime`, non-empty `rmdir`, permission failures.

## Coverage

- Unit: `test_fs_io_safety`, `test_fs_normalize` (12 cases,
  including Windows drive/UNC behavior — NUL-termination fix
  `ef6601c`), env round-trip.
- Integration: `files-expansion` (copy/move/normalize/temp/cwd/
  mtime), atomic-fmt and symlink suites, `por clean` keep/remove
  checks — `tests/integration.sh` (88 checks).
- Spec: §12.5 in `tests/spec.sh`.

## Limitations

- **Text-oriented**: APIs take/return `Text`; there is no binary
  blob type, so binary files are not safely round-trippable.
- `mtime` has one-second resolution (epoch seconds).
- `list` is one level (no built-in recursive walker; `por clean` and
  friends do their own hardened walks).
- `read_lines` is `Strings.split(read(text), "\n")`: it splits on
  `\n` only — on CRLF files the trailing `\r` stays part of the line
  (trim with `Strings.trim` if needed), and an unterminated last
  line is still returned.
- No file locking, no `fsync`-of-directory guarantee on rename (the
  file itself is fsynced), no watch/notify.
- `set_env` affects the current process only (POSIX `setenv` /
  Windows `_putenv_s`).

## Example

```pooria
use Files.
let p be Files.join(Files.temp_dir(), "demo.txt").
Files.write(p, "hello").
print(Files.exists(p)).
print(Files.read(p)).
Files.remove(p).
```
