/* Test harness: runs the production WASM/WASI execution path in a
 * disposable Node worker_thread per program (like the browser's
 * disposable Worker per run), with a host-enforced timeout that
 * terminates the thread -- infinite loops cannot hang the suite, and
 * each run gets a fresh WASI instance and guest filesystem.
 *
 * Also provides the native `por` comparison runner used to prove the
 * browser engine executes the REAL POORIA compiler/VM semantics.
 */
import { Worker } from 'node:worker_threads';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const wasmPath = path.join(repoRoot, 'public/por.wasm');
export const nativeCompiler = path.join(repoRoot, 'vendor/pooria-language/por');
const workerEntry = path.join(repoRoot, 'tests/wasm-worker.mjs');

export class WasmWorkerHandle {
  constructor() {
    this.worker = new Worker(workerEntry, { type: 'module' });
    this.pending = new Map();
    this.nextId = 0;
    this.worker.on('message', message => {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      if (message.kind === 'output') {
        entry[message.stream] += message.text || '';
      } else if (message.kind === 'done') {
        this.settle(entry, { ...message, stdout: entry.stdout, stderr: entry.stderr, timedOut: false });
      } else if (message.kind === 'fatal') {
        this.settle(entry, {
          status: 'fatal', code: message.code, message: message.message,
          exitCode: null, stdout: entry.stdout, stderr: entry.stderr, timedOut: false
        });
      }
    });
    this.worker.on('error', error => {
      for (const entry of [...this.pending.values()]) {
        this.settle(entry, {
          status: 'fatal', code: 'engine-error', message: String(error?.message || error),
          exitCode: null, stdout: entry.stdout, stderr: entry.stderr, timedOut: false
        });
      }
    });
  }

  settle(entry, result) {
    clearTimeout(entry.timer);
    this.pending.delete(entry.id);
    entry.resolve(result);
  }

  /* Runs one program. Resolves (never rejects) with
   * {status, exitCode, stdout, stderr, memoryBytes, elapsedMs,
   *  timedOut, ...}. On timeout the worker thread is terminated --
   * the same host-enforced strategy as the browser UI -- and the
   * handle must not be reused afterwards. */
  run({ sources, files, stdin = '', mode = 'run', mainFile = 'main.pooria', timeoutMs = 5000 } = {}) {
    const id = ++this.nextId;
    const startedAt = Date.now();
    return new Promise(resolve => {
      const entry = { id, resolve, stdout: '', stderr: '', timer: null };
      entry.timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        // terminate() is fire-and-forget; the thread is wedged in a
        // synchronous guest loop, which is exactly what it handles.
        this.worker.terminate().catch(() => {});
        resolve({
          status: 'timeout', code: 'timeout', exitCode: null,
          stdout: entry.stdout, stderr: entry.stderr, timedOut: true,
          elapsedMs: Date.now() - startedAt, memoryBytes: null
        });
      }, timeoutMs);
      this.pending.set(id, entry);
      this.worker.postMessage({ id, wasmPath, sources, files, stdin, mode, mainFile });
    });
  }

  async terminate() {
    for (const entry of [...this.pending.values()]) {
      clearTimeout(entry.timer);
      entry.resolve({
        status: 'timeout', code: 'terminated', exitCode: null,
        stdout: entry.stdout, stderr: entry.stderr, timedOut: true, elapsedMs: null, memoryBytes: null
      });
    }
    this.pending.clear();
    await this.worker.terminate().catch(() => {});
  }
}

export async function runWasmIsolated(options = {}) {
  const handle = new WasmWorkerHandle();
  try {
    return await handle.run(options);
  } finally {
    await handle.terminate();
  }
}

/* Run the native `por` binary in a fresh temp directory with a
 * relative entry path, so diagnostics use the same relative paths the
 * WASM run sees after workspace/ normalization. */
export async function runNative({ sources, stdin = '', timeoutMs = 8000, tempRoot } = {}) {
  const parent = tempRoot || await mkdtemp(path.join(os.tmpdir(), 'pooria-native-'));
  const dir = await mkdtemp(path.join(parent, 'native-'));
  try {
    for (const [name, content] of Object.entries(sources)) {
      const full = path.join(dir, name);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, content);
    }
    const result = spawnSync(nativeCompiler, ['run', 'main.pooria'], {
      cwd: dir, input: stdin, encoding: 'utf8', timeout: timeoutMs
    });
    if (result.error) throw result.error;
    return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/* Normalize path prefixes so native and WASM stderr can be compared:
 * native runs see "main.pooria"/"./helpers.pooria", WASM runs see
 * "workspace/main.pooria". Messages, lines, and columns must match
 * exactly after this normalization. */
export function normalizeProgramStderr(text) {
  return String(text ?? '')
    .replaceAll('workspace/', '')
    .replace(/(^|\n)\.\//g, '$1');
}
