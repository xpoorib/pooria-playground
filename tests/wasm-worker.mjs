/* Node worker_thread entry for isolated WASM test executions.
 * Mirrors the browser worker's protocol (one execution at a time,
 * structured done/fatal messages) using the same src/engine-runner.js
 * core, so tests exercise the production execution path -- filesystem
 * construction, limits, and status mapping included. */
import { parentPort } from 'node:worker_threads';
import { readFile } from 'node:fs/promises';
import { compileEngine, executeEngine } from '../src/engine-runner.js';
import { PlaygroundError } from '../src/execution-limits.js';

let modulePromise = null;
let busy = false;

parentPort.on('message', async message => {
  const id = message?.id;
  if (busy) {
    parentPort.postMessage({ id, kind: 'fatal', code: 'busy', message: 'WASM test worker is already executing a program.' });
    return;
  }
  busy = true;
  try {
    if (!modulePromise) {
      modulePromise = compileEngine(new Uint8Array(await readFile(message.wasmPath)));
      modulePromise.catch(() => { modulePromise = null; });
    }
    const module = await modulePromise;
    const files = Array.isArray(message.files)
      ? message.files
      : Object.entries(message.sources || {}).map(([name, content]) => ({ name, content }));
    const result = await executeEngine({
      module,
      mode: message.mode || 'run',
      files,
      mainFile: message.mainFile || 'main.pooria',
      stdin: message.stdin || '',
      interactive: false,
      onOutput: (stream, text) => parentPort.postMessage({ id, kind: 'output', stream, text })
    });
    parentPort.postMessage({ id, kind: 'done', ...result });
  } catch (error) {
    parentPort.postMessage({
      id,
      kind: 'fatal',
      code: error instanceof PlaygroundError ? error.code : 'engine-error',
      message: error?.message || String(error)
    });
  } finally {
    busy = false;
  }
});
