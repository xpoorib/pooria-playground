# Async runtime — staged, not implemented

**Status: Missing (staged).** This document is the honest state of
concurrency in POORIA as of branch `arena/e7904d41-pooria-language`
(README/STATUS/audit references agree: nothing below is shipped).

## What exists today

- **Blocking I/O with timeouts.** `Net.tcp_*` calls block with
  millisecond timeouts (`<= 0` = infinite); `HTTP.http_request`
  blocks with a second-granularity timeout; `Time.sleep(ms)` blocks
  the process.
- **Sequential servers are possible.** A POORIA program can
  `tcp_listen`, then loop `tcp_accept` → handle → `tcp_close`, as the
  framework PoC does (`examples/framework-readiness/app.pooria`, raw
  `Net.tcp_*` because there is **no exec native** — the program
  cannot hand off to a subprocess either).
- **The VM is single-threaded.** One program, one thread of control;
  no shared-memory races are possible from POORIA code because there
  is no way to create a second thread from POORIA.

## What does not exist

- No `async` / `await` / `spawn` / `select` keywords — and none are
  faked by macros or hidden threads.
- No scheduler, event loop, timers wheel, or promise/future type.
- No thread or process natives (by design — see root
  `SECURITY.md`: no exec native).
- No nonblocking socket mode (`tcp_recv` with a timeout is the
  finest granularity available).

## Why it is staged

An async surface is a language-level commitment (syntax, stdlib
shapes, error semantics, GC interaction with suspended frames). The
project's rule is: no fake async keywords, no partial
implementation advertised as working. The blocking model above is
fully tested (unit `test_net_tcp`, integration loopback, live PoC)
and is the contract until a real scheduler lands.

## Implications for frameworks

- CPU-bound request handling is fine; **concurrent I/O-bound
  handling is not** — one connection at a time per process.
- Workaround patterns that work today: short timeouts, small
  payloads, accept-loop fairness (handle quickly, close), and
  multi-process deployment at the OS level (each process runs its
  own accept loop).
- Long-poll / SSE-style responses occupy the connection until done.

## Planned direction (not implemented, not scheduled)

Recorded for the roadmap only: a cooperative scheduler with
explicit suspension points would need (1) VM support for resumable
frames, (2) readiness-based socket natives, (3) timer integration,
(4) stdlib promise/collection shapes, (5) spec sections — in that
order, each landing with tests before the next. No keyword or API in
this section may be documented as working until its tests exist.

Related: `docs/NETWORKING.md` (blocking contract),
`docs/FRAMEWORK_READINESS_AUDIT.md` row 18, root `SECURITY.md`
(no exec native).
