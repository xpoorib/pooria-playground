import { WASI, WASIProcExit, File, OpenFile, ConsoleStdout, PreopenDirectory, Directory } from '@bjorn3/browser_wasi_shim';

const MAX_SOURCE_BYTES = 1024 * 1024;
const MAX_FILES = 32;
const MAX_OUTPUT_BYTES = 512 * 1024;
const encoder = new TextEncoder();
let compiledEngine;
let activeRequestId = null;
let inputResolver = null;
let inputQueue = new Uint8Array(0);
let inputOffset = 0;
let outputBytes = 0;
let outputTruncated = false;

self.onmessage = event => {
  const data = event.data;
  if (data?.type === 'input') {
    if (data.id === activeRequestId && inputResolver) {
      const line = String(data.text ?? '');
      const bytes = encoder.encode(line.endsWith('\n') ? line : `${line}\n`);
      const remaining = inputQueue.subarray(inputOffset);
      inputQueue = new Uint8Array(remaining.length + bytes.length);
      inputQueue.set(remaining); inputQueue.set(bytes, remaining.length); inputOffset = 0;
      const resume = inputResolver; inputResolver = null; resume();
    }
    return;
  }
  void handleRequest(data);
};

async function handleRequest(data) {
  const requestId = data?.id;
  activeRequestId = requestId;
  outputBytes = 0; outputTruncated = false;
  try {
    if (!['run', 'check', 'format'].includes(data?.mode)) throw new Error('Unknown worker request.');
    const entries = normalizeFiles(data.files, data.mainFile);
    const sourceBytes = entries.reduce((sum, [, source]) => sum + encoder.encode(source).byteLength, 0);
    if (sourceBytes > MAX_SOURCE_BYTES) throw new Error('Project source exceeds the 1 MiB execution limit.');
    if (!compiledEngine) {
      const response = await fetch(data.engineUrl, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`Unable to load the local POORIA engine (${response.status}).`);
      compiledEngine = await WebAssembly.compile(await response.arrayBuffer());
    }
    const stdinText = String(data.stdin ?? '').slice(0, 262144);
    inputQueue = encoder.encode(stdinText);
    inputOffset = 0;
    const files = new Map(entries.map(([name, source]) => [name, new File(encoder.encode(source))]));
    const mainName = safePath(data.mainFile || 'main.pooria');
    const root = buildDirectoryTree(files);
    const stdin = new OpenFile(new File(inputQueue, { readonly: true }));
    const stdOutDecoder = new TextDecoder('utf-8', { fatal: false });
    const stdErrDecoder = new TextDecoder('utf-8', { fatal: false });
    const emit = (stream, text) => {
      if (!text || outputTruncated) return;
      const bytes = encoder.encode(text).byteLength;
      if (outputBytes + bytes > MAX_OUTPUT_BYTES) {
        outputTruncated = true;
        self.postMessage({ id: requestId, kind: 'output', stream: 'stderr', text: '\n[output limit reached: 512 KiB]\n' });
        return;
      }
      outputBytes += bytes;
      self.postMessage({ id: requestId, kind: 'output', stream, text });
    };
    const stdout = new ConsoleStdout(bytes => emit('stdout', stdOutDecoder.decode(bytes, { stream: true })));
    const stderr = new ConsoleStdout(bytes => emit('stderr', stdErrDecoder.decode(bytes, { stream: true })));
    const fds = [stdin, stdout, stderr, new PreopenDirectory('/', root.contents)];
    const modeArg = data.mode === 'check' ? '--check' : data.mode === 'format' ? '--format' : null;
    const args = modeArg ? [modeArg, `workspace/${mainName}`] : [`workspace/${mainName}`];
    const wasi = new WASI(['por-browser', ...args], ['LANG=C.UTF-8'], fds, { debug: false });
    const startedAt = performance.now();
    const supportsJspi = data.mode === 'run' && typeof WebAssembly.Suspending === 'function' && typeof WebAssembly.promising === 'function';
    if (supportsJspi && inputQueue.length && inputQueue.at(-1) !== 10) {
      const lineTerminated = new Uint8Array(inputQueue.length + 1);
      lineTerminated.set(inputQueue); lineTerminated[inputQueue.length] = 10; inputQueue = lineTerminated;
    }
    let instance;
    if (supportsJspi) {
      const syncRead = wasi.wasiImport.fd_read;
      wasi.wasiImport.fd_read = new WebAssembly.Suspending(async (fd, iovecs, count, bytesRead) => {
        if (fd !== 0) return syncRead(fd, iovecs, count, bytesRead);
        while (inputOffset >= inputQueue.length) {
          self.postMessage({ id: requestId, kind: 'need-input' });
          await new Promise(resolve => { inputResolver = resolve; });
        }
        const view = new DataView(instance.exports.memory.buffer);
        const heap = new Uint8Array(instance.exports.memory.buffer);
        let copied = 0;
        for (let index = 0; index < count && inputOffset < inputQueue.length; index++) {
          const entry = iovecs + index * 8;
          const pointer = view.getUint32(entry, true);
          const length = view.getUint32(entry + 4, true);
          const amount = Math.min(length, inputQueue.length - inputOffset);
          heap.set(inputQueue.subarray(inputOffset, inputOffset + amount), pointer);
          inputOffset += amount; copied += amount;
        }
        view.setUint32(bytesRead, copied, true);
        return 0;
      });
    }
    instance = await WebAssembly.instantiate(compiledEngine, {
      wasi_snapshot_preview1: wasi.wasiImport,
      wasi_unstable: wasi.wasiImport
    });
    const initialBytes = instance.exports.memory?.buffer?.byteLength ?? 0;
    let exitCode;
    if (supportsJspi) {
      try {
        await WebAssembly.promising(instance.exports._start)();
        exitCode = 0;
      } catch (error) {
        if (error instanceof WASIProcExit) exitCode = error.code;
        else throw error;
      }
    } else {
      exitCode = wasi.start(instance);
    }
    const finalBytes = instance.exports.memory?.buffer?.byteLength ?? initialBytes;
    emit('stdout', stdOutDecoder.decode());
    emit('stderr', stdErrDecoder.decode());
    self.postMessage({
      id: requestId, kind: 'done', mode: data.mode, exitCode,
      elapsedMs: Math.round(performance.now() - startedAt), memoryBytes: finalBytes,
      memoryGrowthBytes: Math.max(0, finalBytes - initialBytes), interactiveInput: supportsJspi
    });
  } catch (error) {
    self.postMessage({ id: requestId, kind: 'fatal', message: error?.message || String(error) });
  } finally {
    activeRequestId = null;
    inputResolver = null;
  }
}

function normalizeFiles(input, mainFile) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_FILES) throw new Error('Project must contain 1–32 source files.');
  const seen = new Set();
  const files = input.map(file => {
    const name = safePath(file?.name);
    if (!name.endsWith('.pooria')) throw new Error(`Only .pooria sources can be run (${name}).`);
    if (seen.has(name)) throw new Error(`Duplicate project file: ${name}`);
    seen.add(name);
    if (typeof file.content !== 'string') throw new Error(`Invalid source file: ${name}`);
    return [name, file.content];
  });
  const normalizedMain = safePath(mainFile || 'main.pooria');
  if (!seen.has(normalizedMain)) throw new Error(`Main source not found: ${normalizedMain}`);
  return files;
}

function safePath(value) {
  const path = String(value || '').replaceAll('\\', '/');
  const segments = path.split('/').filter(Boolean);
  if (!segments.length || segments.some(segment => segment === '.' || segment === '..' || segment.includes('\0')) || /^[A-Za-z]:/.test(path) || path.startsWith('/')) {
    throw new Error('Project filenames must be relative and cannot contain traversal segments.');
  }
  return segments.join('/');
}

function buildDirectoryTree(files) {
  const root = new Directory(new Map());
  for (const [name, file] of files) {
    const parts = name.split('/');
    let directory = root;
    for (const part of parts.slice(0, -1)) {
      let child = directory.contents.get(part);
      if (!child) { child = new Directory(new Map()); child.parent = directory; directory.contents.set(part, child); }
      if (!(child instanceof Directory)) throw new Error(`Project path conflicts with a directory: ${name}`);
      directory = child;
    }
    directory.contents.set(parts.at(-1), file);
  }
  return root;
}
