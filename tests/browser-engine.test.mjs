import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory, Directory } from '@bjorn3/browser_wasi_shim';

const root = process.cwd();
const nativeCompiler = path.join(root, 'vendor/pooria-language/por');
const wasmBytes = new Uint8Array(await readFile(path.join(root, 'public/por.wasm')));
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'pooria-playground-'));
let nativeReady = false;

before(() => {
  execFileSync('make', ['-C', 'vendor/pooria-language', 'por'], { cwd: root, stdio: 'inherit' });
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
  const native = await runNative({ 'main.pooria': source });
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

async function compareWithNative(sources, stdin = '') {
  const wasm = await runWasm(sources, stdin);
  const native = await runNative(sources, stdin);
  assert.equal(wasm.exitCode, native.status, `WASI stderr: ${wasm.stderr}\nNative stderr: ${native.stderr}`);
  assert.equal(wasm.stdout, native.stdout);
  assert.equal(wasm.stderr, native.stderr);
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

async function runNative(sources, stdin = '') {
  assert.ok(nativeReady);
  const dir = await mkdtemp(path.join(tempRoot, 'native-'));
  for (const [name, content] of Object.entries(sources)) {
    const full = path.join(dir, name);
    await import('node:fs/promises').then(fs => fs.mkdir(path.dirname(full), { recursive: true }));
    await writeFile(full, content);
  }
  const result = spawnSync(nativeCompiler, ['run', path.join(dir, 'main.pooria')], { input: stdin, encoding: 'utf8', timeout: 5000 });
  await rm(dir, { recursive: true, force: true });
  if (result.error) throw result.error;
  return result;
}

async function runWasm(sources, stdin = '', mode = 'run') {
  const workspace = new Directory(new Map());
  for (const [name, content] of Object.entries(sources)) {
    const parts = name.split('/'); let directory = workspace;
    for (const part of parts.slice(0, -1)) {
      let next = directory.contents.get(part);
      if (!next) { next = new Directory(new Map()); next.parent = directory; directory.contents.set(part, next); }
      directory = next;
    }
    directory.contents.set(parts.at(-1), new File(new TextEncoder().encode(content)));
  }
  const rootContents = new Directory(new Map([['workspace', workspace]]));
  const output = { stdout: '', stderr: '' };
  const stdoutDecoder = new TextDecoder(); const stderrDecoder = new TextDecoder();
  const stdout = new ConsoleStdout(bytes => output.stdout += stdoutDecoder.decode(bytes, { stream: true }));
  const stderr = new ConsoleStdout(bytes => output.stderr += stderrDecoder.decode(bytes, { stream: true }));
  const stdinFile = new OpenFile(new File(new TextEncoder().encode(stdin), { readonly: true }));
  const args = mode === 'format' ? ['por-browser', '--format', 'workspace/main.pooria'] : mode === 'check' ? ['por-browser', '--check', 'workspace/main.pooria'] : ['por-browser', 'workspace/main.pooria'];
  const wasi = new WASI(args, [], [stdinFile, stdout, stderr, new PreopenDirectory('/', rootContents.contents)], { debug: false });
  const module = await WebAssembly.compile(wasmBytes);
  const instance = await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: wasi.wasiImport,
    wasi_unstable: wasi.wasiImport
  });
  const memoryBefore = instance.exports.memory.buffer.byteLength;
  const exitCode = wasi.start(instance);
  output.stdout += stdoutDecoder.decode(); output.stderr += stderrDecoder.decode();
  return { ...output, exitCode, memoryBytes: instance.exports.memory.buffer.byteLength, memoryBefore };
}

function normalizeDiagnostics(stderr) {
  return stderr.trim().split('\n').filter(Boolean).map(line => line.replace(/^.*?:(\d+):(\d+):/, 'L$1:C$2:'));
}

test.after(async () => { await rm(tempRoot, { recursive: true, force: true }); });
