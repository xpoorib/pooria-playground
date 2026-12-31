/* Security and resource-limit tests for the browser execution path.
 *
 * Every WASM execution below goes through the production runner
 * (src/engine-runner.js) in a disposable Node worker_thread with a
 * host-enforced timeout -- the same isolation the browser worker
 * provides. Invalid, infinite, resource-intensive, and malformed
 * programs must terminate with an honest status, never hang the host,
 * never fake success, and never reach host filesystem/network/env.
 */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { repoRoot, runWasmIsolated, runNative, normalizeProgramStderr, WasmWorkerHandle } from './helpers/wasm-harness.mjs';
import { MAX_OUTPUT_BYTES, normalizeFiles, safePath } from '../src/execution-limits.js';
import { parseDiagnostics, classifyRun, runtimeDiagnostic } from '../src/diagnostics.js';

const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'pooria-security-'));
before(() => {
  execFileSync('make', ['-C', 'vendor/pooria-language', 'por'], { cwd: repoRoot, stdio: 'inherit' });
});

async function compareWithNative(sources, stdin = '', timeoutMs = 8000) {
  const wasm = await runWasmIsolated({ sources, stdin, timeoutMs });
  const native = await runNative({ sources, stdin, tempRoot });
  assert.equal(wasm.timedOut, false, `WASM timed out: ${wasm.stdout}`);
  assert.equal(wasm.exitCode, native.status, `WASM stderr: ${wasm.stderr}\nNative stderr: ${native.stderr}`);
  assert.equal(wasm.stdout, native.stdout);
  assert.equal(normalizeProgramStderr(wasm.stderr), normalizeProgramStderr(native.stderr));
  return wasm;
}

test('invalid syntax is a real compile error matching native diagnostics', async () => {
  const wasm = await compareWithNative({ 'main.pooria': '@@@\n' });
  assert.equal(wasm.exitCode, 1);
  assert.equal(wasm.stdout, '');
  const diagnostics = parseDiagnostics(wasm.stderr);
  assert.ok(diagnostics.length > 0);
  assert.equal(classifyRun({ exitCode: wasm.exitCode, stderrText: wasm.stderr }), 'compile-error');
});

test('moderately nested expressions execute identically in native and WASM', async () => {
  const source = `print(${'('.repeat(1000)}1${')'.repeat(1000)}).\n`;
  const wasm = await compareWithNative({ 'main.pooria': source });
  assert.equal(wasm.exitCode, 0);
  assert.equal(wasm.stdout, '1\n');
});

test('deeply nested expressions fail with a real nesting diagnostic in both engines', async () => {
  // The browser build lowers the compiler's nesting limits (JS host
  // stack counts WASM frames) -- the diagnostic is still the upstream
  // compiler's, with the browser limit stated in the message.
  const source = `print(${'('.repeat(20000)}1${')'.repeat(20000)}).\n`;
  const wasm = await runWasmIsolated({ sources: { 'main.pooria': source }, timeoutMs: 8000 });
  assert.equal(wasm.exitCode, 1);
  assert.match(wasm.stderr, /expression too deeply nested \(limit 2000\)/);
  assert.equal(classifyRun({ exitCode: wasm.exitCode, stderrText: wasm.stderr }), 'compile-error');
  const native = await runNative({ sources: { 'main.pooria': source }, tempRoot });
  assert.equal(native.status, 1);
  assert.match(native.stderr, /expression too deeply nested \(limit 12000\)/);
});

test('NUL-containing (binary) source is rejected as malformed before execution', async () => {
  const result = await runWasmIsolated({ sources: { 'main.pooria': 'print(1).\n\0print(2).\n' }, timeoutMs: 4000 });
  assert.equal(result.status, 'fatal');
  assert.equal(result.code, 'validation');
  assert.match(result.message, /NUL byte/);
  assert.equal(result.stdout, '');
});

test('empty source is an honest no-output success (upstream semantics)', async () => {
  const wasm = await compareWithNative({ 'main.pooria': '' });
  assert.equal(wasm.exitCode, 0);
  assert.equal(wasm.stdout, '');
});

test('uncaught runtime errors match native and carry a trace-derived location', async () => {
  const wasm = await compareWithNative({ 'main.pooria': 'print("before").\nprint(1 / 0).\nprint("after").\n' });
  assert.equal(wasm.exitCode, 1);
  assert.equal(wasm.stdout, 'before\n');
  assert.match(wasm.stderr, /uncaught error \(fault\): division by zero/);
  assert.equal(classifyRun({ exitCode: wasm.exitCode, stderrText: wasm.stderr }), 'runtime-error');
  const located = runtimeDiagnostic(wasm.stderr);
  assert.equal(located.file, 'main.pooria');
  assert.equal(located.line, 2);
});

test('explicit exit(N) propagates the code without an error classification', async () => {
  const wasm = await compareWithNative({ 'main.pooria': 'use IO.\nprint("bye").\nIO.exit(3).\n' });
  assert.equal(wasm.exitCode, 3);
  assert.equal(wasm.stderr, '');
  assert.equal(classifyRun({ exitCode: wasm.exitCode, stderrText: wasm.stderr }), 'exited');
});

test('input() at EOF is a real runtime error, not fake success', async () => {
  const wasm = await runWasmIsolated({
    sources: { 'main.pooria': 'let x be input("P? ").\nprint(x).\n' },
    stdin: '', timeoutMs: 4000
  });
  assert.equal(wasm.exitCode, 1);
  assert.match(wasm.stderr, /end of input/);
});

test('silent infinite loop is terminated by the host timeout and the next run recovers', async () => {
  const loop = await runWasmIsolated({
    sources: { 'main.pooria': 'let i be 0.\nwhile true do\n  set i to i + 1.\nend\n' },
    timeoutMs: 1000
  });
  assert.equal(loop.status, 'timeout');
  assert.equal(loop.timedOut, true);
  assert.ok(loop.elapsedMs < 4000, `timeout took ${loop.elapsedMs}ms`);
  // A fresh disposable worker is unaffected by the killed run.
  const after = await runWasmIsolated({ sources: { 'main.pooria': 'print("recovered").\n' }, timeoutMs: 4000 });
  assert.equal(after.exitCode, 0, after.stderr);
  assert.equal(after.stdout, 'recovered\n');
});

test('output flooding stops at the output limit instead of running to completion', async () => {
  const result = await runWasmIsolated({
    sources: { 'main.pooria': 'let i be 0.\nwhile i < 1000000 do\n  print("hello world hello world hello world hello world").\n  set i to i + 1.\nend\nprint("done").\n' },
    timeoutMs: 10000
  });
  assert.equal(result.status, 'output-limit');
  assert.equal(result.timedOut, false);
  assert.ok(new TextEncoder().encode(result.stdout).byteLength <= MAX_OUTPUT_BYTES);
  assert.ok(!result.stdout.includes('done'));
});

test('memory exhaustion terminates with the compiler OOM exit instead of trapping or hanging', async () => {
  const result = await runWasmIsolated({
    sources: { 'main.pooria': 'let s be "x".\nlet i be 0.\nwhile i < 40 do\n  set s to s + s.\n  set i to i + 1.\nend\nprint("unreachable").\n' },
    timeoutMs: 10000
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.exitCode, 70);
  assert.match(result.stderr, /out of memory/);
  assert.ok(result.memoryBytes <= 128 * 1024 * 1024);
});

test('unbounded recursion hits the VM stack limit and terminates', async () => {
  const result = await runWasmIsolated({
    sources: { 'main.pooria': 'function f(n as Int) as Int\n  return f(n + 1).\nend\nprint(f(0)).\n' },
    timeoutMs: 5000
  });
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /call stack overflow/);
  assert.equal(classifyRun({ exitCode: result.exitCode, stderrText: result.stderr }), 'runtime-error');
});

test('guest cannot read host files via absolute paths or traversal', async () => {
  const attempts = ['/etc/passwd', '../por.wasm', 'workspace/../../etc/passwd', '/por.wasm', 'workspace/../por.wasm'];
  for (const target of attempts) {
    const source = `use Files.\nattempt\n  print(Files.read(${JSON.stringify(target)})).\nrescue e as Error\n  print("ERR " + e.kind).\nend\n`;
    const result = await runWasmIsolated({ sources: { 'main.pooria': source }, timeoutMs: 4000 });
    assert.equal(result.exitCode, 0, `${target}: ${result.stderr}`);
    assert.match(result.stdout, /^ERR /, `${target} unexpectedly readable: ${result.stdout.slice(0, 80)}`);
    assert.ok(!result.stdout.includes('root:'), `${target} leaked host file content`);
  }
});

test('guest filesystem root contains only workspace/ and the environment is minimal', async () => {
  const source = [
    'use Files.',
    'print(Files.list("/")).',
    'print("[" + Files.env("PATH") + "]").',
    'print(Files.env("LANG")).',
    'print("[" + Files.env("POORIA_SECRET") + "]").',
    ''
  ].join('\n');
  const result = await runWasmIsolated({ sources: { 'main.pooria': source }, timeoutMs: 4000 });
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.stdout, '[workspace]\n[]\nC.UTF-8\n[]\n');
});

test('guest writes are confined to the throwaway filesystem and discarded between runs', async () => {
  const writer = await runWasmIsolated({
    sources: { 'main.pooria': 'use Files.\nFiles.write("out.txt", "data-123").\nprint(Files.read("out.txt")).\n' },
    timeoutMs: 4000
  });
  assert.equal(writer.stdout, 'data-123\n');
  const reader = await runWasmIsolated({
    sources: { 'main.pooria': 'use Files.\nattempt\n  print(Files.read("out.txt")).\nrescue e as Error\n  print("ERR " + e.kind).\nend\n' },
    timeoutMs: 4000
  });
  assert.equal(reader.stdout, 'ERR io\n');
});

test('network capabilities fail closed with explicit unsupported errors', async () => {
  const net = await runWasmIsolated({
    sources: { 'main.pooria': 'use Net.\nattempt\n  let h be Net.tcp_connect("127.0.0.1", 9, 100).\n  print(h).\nrescue e as Error\n  print("ERR " + e.kind + ": " + e.message).\nend\n' },
    timeoutMs: 4000
  });
  assert.match(net.stdout, /raw TCP sockets are unavailable in the browser sandbox/);
  const http = await runWasmIsolated({
    sources: { 'main.pooria': 'use HTTP.\nattempt\n  print(HTTP.get("http://example.com/")).\nrescue e as Error\n  print("ERR " + e.kind + ": " + e.message).\nend\n' },
    timeoutMs: 4000
  });
  assert.match(http.stdout, /network access is unavailable in the offline browser runtime/);
});

test('guest filesystem write flooding stops at the fs limit', async () => {
  const result = await runWasmIsolated({
    sources: { 'main.pooria': 'use Files.\nuse Strings.\nlet s be Strings.repeat("y", 1048576).\nlet i be 0.\nwhile i < 100 do\n  Files.write("big.txt", s).\n  set i to i + 1.\nend\nprint("done").\n' },
    timeoutMs: 10000
  });
  assert.equal(result.status, 'fs-limit');
  assert.equal(result.timedOut, false);
});

test('guest file-creation flooding stops at the creation limit', async () => {
  const result = await runWasmIsolated({
    sources: { 'main.pooria': 'use Files.\nlet i be 0.\nwhile i < 5000 do\n  Files.write("f" + to_text(i) + ".txt", "").\n  set i to i + 1.\nend\nprint("done").\n' },
    timeoutMs: 10000
  });
  assert.equal(result.status, 'fs-limit');
});

test('quoted import traversal cannot escape the project', async () => {
  const wasm = await runWasmIsolated({ sources: { 'main.pooria': 'use "../secret".\nprint(1).\n' }, timeoutMs: 4000 });
  assert.equal(wasm.exitCode, 1);
  assert.match(wasm.stderr, /cannot load module/);
});

test('oversized stdin is rejected before execution', async () => {
  const result = await runWasmIsolated({
    sources: { 'main.pooria': 'let x be input("?").\nprint(x).\n' },
    stdin: 'x'.repeat(300 * 1024), timeoutMs: 4000
  });
  assert.equal(result.status, 'fatal');
  assert.equal(result.code, 'validation');
  assert.match(result.message, /256 KiB/);
});

test('project validation rejects malformed projects (unit)', () => {
  const good = [{ name: 'main.pooria', content: 'print(1).\n' }];
  assert.deepEqual(normalizeFiles(good, 'main.pooria'), [['main.pooria', 'print(1).\n']]);
  const cases = [
    ['no files', [], 'main.pooria'],
    ['too many files', Array.from({ length: 33 }, (_, i) => ({ name: `f${i}.pooria`, content: '' })), 'f0.pooria'],
    ['duplicate', [...good, { name: 'main.pooria', content: '' }], 'main.pooria'],
    ['traversal', [{ name: '../evil.pooria', content: '' }], '../evil.pooria'],
    ['backslash traversal', [{ name: '..\\evil.pooria', content: '' }], '..\\evil.pooria'],
    ['absolute', [{ name: '/main.pooria', content: '' }], '/main.pooria'],
    ['wrong extension', [{ name: 'main.txt', content: '' }], 'main.txt'],
    ['missing main', good, 'other.pooria'],
    ['oversize', [{ name: 'main.pooria', content: 'x'.repeat(1024 * 1024 + 1) }], 'main.pooria'],
    ['deep path', [{ name: `${'a/'.repeat(20)}main.pooria`, content: '' }], `${'a/'.repeat(20)}main.pooria`]
  ];
  for (const [label, files, main] of cases) {
    assert.throws(
      () => normalizeFiles(files, main),
      error => error.code === 'validation',
      label
    );
  }
  assert.throws(() => safePath('a'.repeat(101) + '.pooria'), error => error.code === 'validation');
});

test('check mode reports compiler status without executing', async () => {
  const ok = await runWasmIsolated({ sources: { 'main.pooria': 'print(1 / 0).\n' }, mode: 'check', timeoutMs: 4000 });
  assert.equal(ok.exitCode, 0, ok.stderr);
  assert.match(ok.stdout, /: OK \(/);
  const bad = await runWasmIsolated({ sources: { 'main.pooria': 'let be be .\n' }, mode: 'check', timeoutMs: 4000 });
  assert.equal(bad.exitCode, 1);
  assert.ok(parseDiagnostics(bad.stderr).length > 0);
});

test('concurrent isolated executions do not interfere', async () => {
  const [a, b] = await Promise.all([
    runWasmIsolated({ sources: { 'main.pooria': 'print("A").\n' }, timeoutMs: 5000 }),
    runWasmIsolated({ sources: { 'main.pooria': 'print("B").\n' }, timeoutMs: 5000 })
  ]);
  assert.equal(a.stdout, 'A\n');
  assert.equal(b.stdout, 'B\n');
});

test('a second request to a busy worker is rejected, not executed concurrently', async () => {
  const handle = new WasmWorkerHandle();
  try {
    const first = handle.run({
      sources: { 'main.pooria': 'let i be 0.\nwhile true do\n  set i to i + 1.\nend\n' },
      timeoutMs: 6000
    });
    const second = await handle.run({ sources: { 'main.pooria': 'print("second").\n' }, timeoutMs: 2000 });
    assert.equal(second.status, 'fatal');
    assert.equal(second.code, 'busy');
    assert.equal(second.stdout, '');
    await handle.terminate();
    const firstResult = await first;
    assert.equal(firstResult.timedOut, true);
  } finally {
    await handle.terminate();
  }
});

test.after(async () => { await rm(tempRoot, { recursive: true, force: true }); });
