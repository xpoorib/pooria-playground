/* Dedicated POORIA execution worker.
 *
 * Trust boundary: this worker is the ONLY place guest POORIA code
 * runs. It is disposable -- the UI creates one per run/lint/format and
 * terminates it on completion, stop, or timeout. The UI (main thread)
 * never instantiates guest code. This worker also handles exactly one
 * execution at a time: a second request while busy is rejected with a
 * structured 'busy' fatal instead of corrupting shared input/output
 * state (the previous implementation let concurrent requests overwrite
 * each other's globals).
 */
import { compileEngine, executeEngine } from './engine-runner.js';
import { PlaygroundError } from './execution-limits.js';

let compiledEnginePromise = null;
let busy = false;
let activeRequestId = null;
let inputResolver = null;

self.onmessage = event => {
  const data = event.data;
  if (data?.type === 'input') {
    if (data.id === activeRequestId && inputResolver) {
      const resume = inputResolver;
      inputResolver = null;
      resume(String(data.text ?? ''));
    }
    return;
  }
  void handleRequest(data);
};

function validateEngineUrl(engineUrl) {
  if (typeof engineUrl !== 'string' || !engineUrl) {
    throw new PlaygroundError('engine-load', 'POORIA engine URL is missing.');
  }
  let url;
  try {
    url = new URL(engineUrl, self.location.href);
  } catch {
    throw new PlaygroundError('engine-load', 'POORIA engine URL is invalid.');
  }
  // The engine must come from this origin (the host UI constructs it
  // from BASE_URL); a worker must never fetch guest-selected code.
  if (url.origin !== self.location.origin || !url.pathname.endsWith('/por.wasm')) {
    throw new PlaygroundError('engine-load', 'Refusing to load a POORIA engine from a non-local URL.');
  }
  return url.href;
}

async function loadEngine(engineUrl) {
  const url = validateEngineUrl(engineUrl);
  if (!compiledEnginePromise) {
    compiledEnginePromise = (async () => {
      const response = await fetch(url, { cache: 'force-cache' });
      if (!response.ok) {
        throw new PlaygroundError('engine-load', `Unable to load the local POORIA engine (${response.status}).`);
      }
      const declaredType = response.headers?.get?.('content-type') || '';
      if (declaredType.includes('text/html')) {
        throw new PlaygroundError('engine-load', 'The POORIA engine request returned HTML instead of WebAssembly (it may not be cached yet); reload the page while online.');
      }
      return compileEngine(await response.arrayBuffer());
    })();
    // Do not cache a failed load forever: the next run may succeed
    // after the service worker/network recovers.
    compiledEnginePromise.catch(() => { compiledEnginePromise = null; });
  }
  return compiledEnginePromise;
}

async function handleRequest(data) {
  const requestId = data?.id;
  if (busy) {
    self.postMessage({
      id: requestId, kind: 'fatal', code: 'busy',
      message: 'POORIA worker is already executing a program. Wait for it to finish or stop it first.'
    });
    return;
  }
  busy = true;
  activeRequestId = requestId;
  try {
    if (!['run', 'check', 'format'].includes(data?.mode)) {
      throw new PlaygroundError('validation', 'Unknown worker request.');
    }
    const module = await loadEngine(data.engineUrl);
    const supportsJspi = data.mode === 'run'
      && typeof WebAssembly.Suspending === 'function'
      && typeof WebAssembly.promising === 'function';
    const result = await executeEngine({
      module,
      mode: data.mode,
      files: data.files,
      mainFile: data.mainFile,
      stdin: String(data.stdin ?? ''),
      interactive: supportsJspi,
      onOutput: (stream, text) => {
        if (activeRequestId === requestId) {
          self.postMessage({ id: requestId, kind: 'output', stream, text });
        }
      },
      onNeedInput: () => new Promise(resolve => {
        inputResolver = resolve;
        if (activeRequestId === requestId) {
          self.postMessage({ id: requestId, kind: 'need-input' });
        }
      })
    });
    self.postMessage({
      id: requestId,
      kind: 'done',
      mode: data.mode,
      status: result.status,
      message: result.message || null,
      exitCode: result.exitCode,
      elapsedMs: result.elapsedMs,
      memoryBytes: result.memoryBytes,
      memoryGrowthBytes: result.memoryGrowthBytes,
      outputBytes: result.outputBytes,
      outputTruncated: result.outputTruncated,
      interactiveInput: result.interactiveInput
    });
  } catch (error) {
    self.postMessage({
      id: requestId,
      kind: 'fatal',
      code: error instanceof PlaygroundError ? error.code : 'engine-error',
      message: error?.message || String(error)
    });
  } finally {
    busy = false;
    activeRequestId = null;
    inputResolver = null;
  }
}
