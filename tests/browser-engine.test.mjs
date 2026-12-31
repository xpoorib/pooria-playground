import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { repoRoot, nativeCompiler, runWasmIsolated, runNative, normalizeProgramStderr } from './helpers/wasm-harness.mjs';

const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'pooria-playground-'));
let nativeReady = false;

before(() => {
  execFileSync('make', ['-C', 'vendor/pooria-language', 'por'], { cwd: repoRoot, stdio: 'inherit' });
  nativeReady = true;
});

test('browser/WASI execution matches native arithmetic, control-flow and output', async () => {
  const source = `function sum(n as Int) as Int\n  let total be 0.\n  for i from 1 to n do\n    set total to total + i.\n  end\n  return total.\nend\nprint(sum(10)).\n`;
  await compareWithNative({ 'main.pooria': source });
});

test('browser/WASI execution matches native standard-library imports', async () => {
  const source = `use Strings.\nprint(Strings.length("POORIA")).\nprint(Strings.reverse("wasm")).\n`;
  await compareWithNative({ 'main.pooria': source });
});

test('browser/WASI receives real stdin for POORIA input()', async () => {
  const source = `let name be input("Name? ").\nprint("Hello, " + name).\n`;
  await compareWithNative({ 'main.pooria': source }, 'Ada Lovelace\n');
});

test('browser/WASI supports multiple project files and quoted imports', async () => {
  const sources = {
    'main.pooria': `use "helpers".\nprint(helpers.twice(21)).\n`,
    'helpers.pooria': `function twice(value as Int) as Int\n  return value * 2.\nend\n`
  };
  await compareWithNative(sources);
});

test('browser formatter matches the native POORIA formatter', async () => {
  const source = `let total be  2.\nprint( total+3).\n`;
  const wasm = await runWasm({ 'main.pooria': source }, '', 'format');
  const native = await nativeFormat(source);
  assert.equal(wasm.exitCode, 0, wasm.stderr);
  assert.equal(wasm.stdout, native);
});

test('compiler failures provide matching, real source diagnostics', async () => {
  const source = `let value as Int be "not an integer".\nprint(value).\n`;
  const wasm = await runWasm({ 'main.pooria': source });
  const native = await runNative({ sources: { 'main.pooria': source }, tempRoot });
  assert.equal(wasm.exitCode, 1);
  assert.equal(native.status, 1);
  const wasmLines = normalizeDiagnostics(wasm.stderr);
  const nativeLines = normalizeDiagnostics(native.stderr);
  assert.ok(wasmLines.length > 0, `expected compiler diagnostics, got: ${wasm.stderr}`);
  assert.deepEqual(wasmLines, nativeLines);
});

test('WASM memory remains under its compiled maximum', async () => {
  const result = await runWasm({ 'main.pooria': `print("bounded").\n` });
  assert.equal(result.exitCode, 0);
  assert.ok(result.memoryBytes <= 128 * 1024 * 1024, `WASM memory was ${result.memoryBytes} bytes`);
});

test('declared WASM memory maximum does not exceed the documented ceiling', async () => {
  const { parseWasmMemoryLimits } = await import('../src/wasm-memory.js');
  const wasmBytes = await readFile(path.join(repoRoot, 'public/por.wasm'));
  const memories = parseWasmMemoryLimits(wasmBytes);
  assert.ok(memories.length > 0, 'engine declares no memory');
  for (const memory of memories) {
    assert.ok(memory.maxPages !== null, 'engine memory is unbounded');
    assert.ok(memory.maxPages * 65536 <= 128 * 1024 * 1024, `declared maximum ${memory.maxPages} pages exceeds 128 MiB`);
  }
});

async function compareWithNative(sources, stdin = '') {
  const wasm = await runWasm(sources, stdin);
  const native = await runNative({ sources, stdin, tempRoot });
  assert.ok(nativeReady);
  assert.equal(wasm.timedOut, false, `WASM run timed out; stdout so far: ${wasm.stdout}`);
  assert.equal(wasm.exitCode, native.status, `WASI stderr: ${wasm.stderr}\nNative stderr: ${native.stderr}`);
  assert.equal(wasm.stdout, native.stdout);
  assert.equal(normalizeProgramStderr(wasm.stderr), normalizeProgramStderr(native.stderr));
}

async function nativeFormat(source) {
  const dir = await mkdtemp(path.join(tempRoot, 'format-'));
  const file = path.join(dir, 'main.pooria');
  await writeFile(file, source);
  const result = spawnSync(nativeCompiler, ['fmt', file], { encoding:'utf8', timeout:5000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const formatted = await readFile(file, 'utf8');
  await rm(dir, { recursive:true, force:true });
  return formatted;
}

/* Production-path WASM execution in a disposable worker_thread (see
 * tests/helpers/wasm-harness.mjs). timeoutMs is a backstop so a hung
 * guest fails the test instead of hanging the suite. */
async function runWasm(sources, stdin = '', mode = 'run') {
  return runWasmIsolated({ sources, files: Object.entries(sources).map(([name, content]) => ({ name, content })), stdin, mode, timeoutMs: 8000 });
}

function normalizeDiagnostics(stderr) {
  return normalizeProgramStderr(stderr).trim().split('\n').filter(Boolean).map(line => line.replace(/^.*?:(\d+):(\d+):/, 'L$1:C$2:'));
}

test.after(async () => { await rm(tempRoot, { recursive: true, force: true }); });
