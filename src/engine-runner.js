/* Core WASI execution of the real POORIA compiler/VM.
 *
 * Shared by the browser worker (src/worker.js) and the Node test
 * harness (tests/wasm-worker.mjs) so both exercise exactly the same
 * filesystem construction, limits, and status mapping. Importing this
 * module never executes guest code; guest POORIA source only ever runs
 * inside the WASI WebAssembly instance created here, in whatever
 * disposable worker/thread the host adapter provides.
 *
 * SECURITY INVARIANT: the preopened filesystem contains exactly one
 * directory, "workspace/", holding the validated project files. The
 * guest environment is a single LANG=C.UTF-8 entry. There are no host
 * file descriptors beyond stdin/stdout/stderr and that preopen, and
 * the WASI shim resolves guest paths strictly inside it.
 */
import { WASI, WASIProcExit, File, OpenFile, ConsoleStdout, PreopenDirectory, Directory } from '@bjorn3/browser_wasi_shim';
import {
  ENGINE_MAX_MEMORY_BYTES,
  MAX_GUEST_CREATED_DIRS,
  MAX_GUEST_CREATED_FILES,
  MAX_GUEST_FILE_BYTES,
  MAX_GUEST_WRITE_BYTES,
  MAX_OUTPUT_BYTES,
  PlaygroundError,
  normalizeFiles,
  safePath,
  validateInputLine,
  validateStdinText
} from './execution-limits.js';

const textEncoder = new TextEncoder();
const OFLAGS_CREAT = 1; // __WASI_OFLAGS_CREAT

export async function compileEngine(bytesOrModule) {
  if (bytesOrModule instanceof WebAssembly.Module) return bytesOrModule;
  const bytes = bytesOrModule instanceof Uint8Array ? bytesOrModule : new Uint8Array(bytesOrModule);
  if (bytes.length < 4 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new PlaygroundError('engine-load', 'The POORIA engine is not a valid WebAssembly module (bad magic bytes). It may have been served incorrectly; clear the site cache and reload.');
  }
  try {
    return await WebAssembly.compile(bytes);
  } catch (error) {
    throw new PlaygroundError('engine-load', `The POORIA engine could not be compiled: ${error?.message || error}`);
  }
}

function buildWorkspaceTree(entries) {
  const root = new Directory(new Map());
  for (const [name, source] of entries) {
    const parts = name.split('/');
    let directory = root;
    for (const part of parts.slice(0, -1)) {
      let child = directory.contents.get(part);
      if (!child) {
        child = new Directory(new Map());
        child.parent = directory;
        directory.contents.set(part, child);
      }
      if (!(child instanceof Directory)) {
        throw new PlaygroundError('validation', `Project path conflicts with a directory: ${name}`);
      }
      directory = child;
    }
    directory.contents.set(parts.at(-1), new File(textEncoder.encode(source)));
  }
  return root;
}

function totalIovecLength(memory, iovecs, count) {
  if (!memory || count < 0) return 0;
  const view = new DataView(memory.buffer);
  let total = 0;
  for (let i = 0; i < count; i++) total += view.getUint32(iovecs + i * 8 + 4, true);
  return total;
}

/* Execute one POORIA program (mode 'run' | 'check' | 'format') in a
 * fresh WASI instance. Returns a result object whose `status` is one
 * of 'ok' | 'output-limit' | 'fs-limit' | 'input-limit' |
 * 'engine-error'. For 'ok', exitCode is the guest process exit code
 * (compiler, runtime, and explicit exit(N) outcomes are distinguished
 * by the caller from stderr -- see src/diagnostics.js classifyRun).
 * Validation failures throw PlaygroundError before instantiation.
 *
 * Timeout enforcement is deliberately NOT here: a synchronous WASI
 * call cannot observe a timer. The host adapter owns a disposable
 * worker/thread and terminates it (browser Worker.terminate / Node
 * worker_threads terminate) when the slice/total deadlines expire. */
export async function executeEngine({
  module,
  mode = 'run',
  files,
  mainFile,
  stdin = '',
  interactive = false,
  onOutput = () => {},
  onNeedInput = null,
  limits = {}
} = {}) {
  if (!['run', 'check', 'format'].includes(mode)) {
    throw new PlaygroundError('validation', 'Unknown execution mode.');
  }
  if (!module) throw new PlaygroundError('engine-load', 'POORIA engine module is missing.');
  const maxOutputBytes = limits.maxOutputBytes ?? MAX_OUTPUT_BYTES;
  const maxGuestWriteBytes = limits.maxGuestWriteBytes ?? MAX_GUEST_WRITE_BYTES;
  const maxGuestFileBytes = limits.maxGuestFileBytes ?? MAX_GUEST_FILE_BYTES;
  const maxCreatedFiles = limits.maxCreatedFiles ?? MAX_GUEST_CREATED_FILES;
  const maxCreatedDirs = limits.maxCreatedDirs ?? MAX_GUEST_CREATED_DIRS;

  const entries = normalizeFiles(files, mainFile);
  const mainName = safePath(mainFile || 'main.pooria');
  const stdinText = validateStdinText(stdin);
  if (interactive && typeof onNeedInput !== 'function') {
    throw new PlaygroundError('validation', 'Interactive input requires an onNeedInput callback.');
  }

  const workspace = buildWorkspaceTree(entries);
  const rootContents = new Directory(new Map([['workspace', workspace]]));

  let outputBytes = 0;
  let outputTruncated = false;
  const decoders = {
    stdout: new TextDecoder('utf-8', { fatal: false }),
    stderr: new TextDecoder('utf-8', { fatal: false })
  };
  const forward = (stream, bytes) => {
    if (!bytes?.length) return;
    if (outputBytes + bytes.byteLength > maxOutputBytes) {
      const remaining = Math.max(0, maxOutputBytes - outputBytes);
      if (remaining > 0) {
        const text = decoders[stream].decode(bytes.subarray(0, remaining), { stream: true });
        if (text) onOutput(stream, text);
        outputBytes += remaining;
      }
      outputTruncated = true;
      throw new PlaygroundError(
        'output-limit',
        `Program output exceeded the ${Math.round(maxOutputBytes / 1024)} KiB execution limit and was stopped.`
      );
    }
    outputBytes += bytes.byteLength;
    const text = decoders[stream].decode(bytes, { stream: true });
    if (text) onOutput(stream, text);
  };
  const stdout = new ConsoleStdout(bytes => forward('stdout', bytes));
  const stderr = new ConsoleStdout(bytes => forward('stderr', bytes));

  let inputQueue = textEncoder.encode(stdinText);
  if (interactive && inputQueue.length && inputQueue[inputQueue.length - 1] !== 10) {
    const terminated = new Uint8Array(inputQueue.length + 1);
    terminated.set(inputQueue);
    terminated[inputQueue.length] = 10;
    inputQueue = terminated;
  }
  let inputOffset = 0;
  const stdinFd = new OpenFile(new File(inputQueue, { readonly: true }));

  const modeArg = mode === 'check' ? '--check' : mode === 'format' ? '--format' : null;
  const args = modeArg ? [modeArg, `workspace/${mainName}`] : [`workspace/${mainName}`];
  const wasi = new WASI(['por-browser', ...args], ['LANG=C.UTF-8'], [
    stdinFd, stdout, stderr, new PreopenDirectory('/', rootContents.contents)
  ], { debug: false });

  let instance = null;
  let guestWriteBytes = 0;
  let createdFiles = 0;
  let createdDirs = 0;
  const memory = () => instance?.exports?.memory;
  const fsLimit = detail => new PlaygroundError(
    'fs-limit',
    `Program exceeded the guest filesystem limit (${detail}) and was stopped.`
  );
  const accountWrite = (fd, length, endOffset = null) => {
    if (fd < 3) return; // stdio is accounted by the output limit, not here
    if (endOffset !== null && endOffset > maxGuestFileBytes) {
      throw fsLimit(`single guest file over ${Math.round(maxGuestFileBytes / (1024 * 1024))} MiB`);
    }
    guestWriteBytes += length;
    if (guestWriteBytes > maxGuestWriteBytes) {
      throw fsLimit(`more than ${Math.round(maxGuestWriteBytes / (1024 * 1024))} MiB written to guest files`);
    }
  };

  const imports = wasi.wasiImport;
  const originalFdWrite = imports.fd_write;
  imports.fd_write = (fd, iovecs, count, nwritten) => {
    if (fd >= 3) accountWrite(fd, totalIovecLength(memory(), iovecs, count));
    return originalFdWrite(fd, iovecs, count, nwritten);
  };
  const originalFdPwrite = imports.fd_pwrite;
  if (originalFdPwrite) {
    imports.fd_pwrite = (fd, iovecs, count, offset, nwritten) => {
      if (fd >= 3) {
        const length = totalIovecLength(memory(), iovecs, count);
        let end = null;
        try { end = Number(BigInt(offset) + BigInt(length)); } catch { end = null; }
        accountWrite(fd, length, end);
      }
      return originalFdPwrite(fd, iovecs, count, offset, nwritten);
    };
  }
  const originalSetSize = imports.fd_filestat_set_size;
  if (originalSetSize) {
    imports.fd_filestat_set_size = (fd, size) => {
      if (fd >= 3) {
        let value = null;
        try { value = BigInt(size); } catch { value = null; }
        if (value !== null && value > BigInt(maxGuestFileBytes)) {
          throw fsLimit(`single guest file over ${Math.round(maxGuestFileBytes / (1024 * 1024))} MiB`);
        }
      }
      return originalSetSize(fd, size);
    };
  }
  const originalSeek = imports.fd_seek;
  if (originalSeek) {
    imports.fd_seek = (fd, offset, whence, resultPtr) => {
      const ret = originalSeek(fd, offset, whence, resultPtr);
      if (ret === 0 && fd >= 3 && memory()) {
        const view = new DataView(memory().buffer);
        if (view.getBigUint64(resultPtr, true) > BigInt(maxGuestFileBytes)) {
          throw fsLimit(`single guest file over ${Math.round(maxGuestFileBytes / (1024 * 1024))} MiB`);
        }
      }
      return ret;
    };
  }
  const originalMkdir = imports.path_create_directory;
  if (originalMkdir) {
    imports.path_create_directory = (...callArgs) => {
      createdDirs += 1;
      if (createdDirs > maxCreatedDirs) throw fsLimit(`more than ${maxCreatedDirs} guest directories`);
      return originalMkdir(...callArgs);
    };
  }
  const originalPathOpen = imports.path_open;
  if (originalPathOpen) {
    imports.path_open = (fd, dirflags, pathPtr, pathLen, oflags, ...rest) => {
      let flags = 0;
      try { flags = Number(oflags); } catch { flags = 0; }
      if (flags & OFLAGS_CREAT) {
        createdFiles += 1;
        if (createdFiles > maxCreatedFiles) throw fsLimit(`more than ${maxCreatedFiles} guest file creations`);
      }
      return originalPathOpen(fd, dirflags, pathPtr, pathLen, oflags, ...rest);
    };
  }

  const supportsJspi = interactive
    && typeof WebAssembly.Suspending === 'function'
    && typeof WebAssembly.promising === 'function';
  if (interactive && !supportsJspi) {
    throw new PlaygroundError('validation', 'Interactive input is not supported by this browser (WebAssembly JSPI unavailable); supply stdin before running.');
  }
  if (supportsJspi) {
    const syncRead = imports.fd_read;
    imports.fd_read = new WebAssembly.Suspending(async (fd, iovecs, count, bytesRead) => {
      if (fd !== 0) return syncRead(fd, iovecs, count, bytesRead);
      while (inputOffset >= inputQueue.length) {
        const line = validateInputLine(await onNeedInput());
        const bytes = textEncoder.encode(line.endsWith('\n') ? line : `${line}\n`);
        const remaining = inputQueue.subarray(inputOffset);
        const merged = new Uint8Array(remaining.length + bytes.length);
        merged.set(remaining);
        merged.set(bytes, remaining.length);
        inputQueue = merged;
        inputOffset = 0;
      }
      const mem = memory();
      const view = new DataView(mem.buffer);
      const heap = new Uint8Array(mem.buffer);
      let copied = 0;
      for (let index = 0; index < count && inputOffset < inputQueue.length; index++) {
        const entry = iovecs + index * 8;
        const pointer = view.getUint32(entry, true);
        const length = view.getUint32(entry + 4, true);
        const amount = Math.min(length, inputQueue.length - inputOffset);
        heap.set(inputQueue.subarray(inputOffset, inputOffset + amount), pointer);
        inputOffset += amount;
        copied += amount;
      }
      view.setUint32(bytesRead, copied, true);
      return 0;
    });
  }

  const startedAt = performance.now();
  let initialBytes = 0;
  try {
    instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: imports,
      wasi_unstable: imports
    });
    initialBytes = instance.exports.memory?.buffer?.byteLength ?? 0;
    if (initialBytes > ENGINE_MAX_MEMORY_BYTES) {
      throw new PlaygroundError('engine-load', 'POORIA engine exceeds the documented 128 MiB memory ceiling.');
    }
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
    for (const stream of ['stdout', 'stderr']) {
      try {
        const tail = decoders[stream].decode();
        if (tail && !outputTruncated) onOutput(stream, tail);
      } catch { /* host callback errors do not change the guest result */ }
    }
    return {
      status: 'ok',
      exitCode,
      elapsedMs: Math.round(performance.now() - startedAt),
      memoryBytes: finalBytes,
      memoryGrowthBytes: Math.max(0, finalBytes - initialBytes),
      outputBytes,
      outputTruncated,
      interactiveInput: supportsJspi
    };
  } catch (error) {
    const finalBytes = instance?.exports?.memory?.buffer?.byteLength ?? initialBytes;
    if (error instanceof PlaygroundError && ['output-limit', 'fs-limit', 'input-limit'].includes(error.code)) {
      return {
        status: error.code,
        exitCode: null,
        message: error.message,
        elapsedMs: Math.round(performance.now() - startedAt),
        memoryBytes: finalBytes,
        memoryGrowthBytes: Math.max(0, finalBytes - initialBytes),
        outputBytes,
        outputTruncated,
        interactiveInput: supportsJspi
      };
    }
    if (error instanceof WASIProcExit) {
      return {
        status: 'ok',
        exitCode: error.code,
        elapsedMs: Math.round(performance.now() - startedAt),
        memoryBytes: finalBytes,
        memoryGrowthBytes: Math.max(0, finalBytes - initialBytes),
        outputBytes,
        outputTruncated,
        interactiveInput: supportsJspi
      };
    }
    const rawMessage = error?.message || String(error);
    return {
      status: 'engine-error',
      exitCode: null,
      // A JS host stack overflow (deep guest recursion in the compiler
      // itself) is reported plainly instead of leaking a V8 RangeError.
      message: /call stack/i.test(rawMessage)
        ? 'Program nesting exhausted the browser compiler stack and was stopped. Simplify deeply nested expressions or blocks.'
        : rawMessage,
      elapsedMs: Math.round(performance.now() - startedAt),
      memoryBytes: finalBytes,
      memoryGrowthBytes: Math.max(0, finalBytes - initialBytes),
      outputBytes,
      outputTruncated,
      interactiveInput: supportsJspi
    };
  }
}
