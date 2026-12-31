/* Shared execution limits and project validation.
 *
 * This module is the single source of truth for every bound the
 * playground imposes on untrusted POORIA programs. It is imported by
 * the browser worker, the UI, the engine build check, and the Node
 * tests so the numbers cannot drift between layers. It has no browser
 * or Node dependencies and never executes guest code.
 */

export const MAX_SOURCE_BYTES = 1024 * 1024; // 1 MiB total project source
export const MAX_FILES = 32;
export const MAX_PATH_SEGMENTS = 16;
export const MAX_PATH_LENGTH = 255;
export const MAX_SEGMENT_LENGTH = 100;
export const MAX_STDIN_BYTES = 256 * 1024;
export const MAX_INPUT_LINE_BYTES = 64 * 1024;
export const MAX_OUTPUT_BYTES = 512 * 1024; // stdout+stderr forwarded to the UI
export const MAX_GUEST_FILE_BYTES = 16 * 1024 * 1024; // any single guest file (seek/set-size/write end)
export const MAX_GUEST_WRITE_BYTES = 16 * 1024 * 1024; // cumulative writes to guest FS files per run
export const MAX_GUEST_CREATED_FILES = 2048; // path_open(O_CREAT) calls per run
export const MAX_GUEST_CREATED_DIRS = 1024; // path_create_directory calls per run
export const MAX_RUN_MS = 6500; // active compute slice before the host terminates the worker
export const MAX_INPUT_WAIT_MS = 120000; // waiting for one interactive input() line
export const MAX_TOTAL_RUN_MS = 120000; // overall wall clock for one run, input waits included
export const ENGINE_MAX_MEMORY_BYTES = 128 * 1024 * 1024; // declared WASM memory maximum

const encoder = new TextEncoder();

/* Structured error for host-side rejection/limit failures. `code` is a
 * stable machine-readable string the UI and tests switch on; `message`
 * is safe to show to the user verbatim. */
export class PlaygroundError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PlaygroundError';
    this.code = code;
  }
}

export function utf8ByteLength(text) {
  return encoder.encode(String(text)).byteLength;
}

/* Validate a project-relative source path. Rejects absolute paths,
 * drive prefixes, NULs, "." / ".." segments, and absurd lengths so a
 * hostile project (e.g. from a share link or import) can never address
 * anything outside the per-run virtual filesystem. */
export function safePath(value) {
  const path = String(value ?? '').replaceAll('\\', '/');
  if (!path || path.length > MAX_PATH_LENGTH || /^[A-Za-z]:/.test(path) || path.startsWith('/')) {
    throw new PlaygroundError('validation', 'Project filenames must be relative paths of at most 255 characters.');
  }
  const segments = path.split('/').filter(Boolean);
  if (!segments.length || segments.length > MAX_PATH_SEGMENTS) {
    throw new PlaygroundError('validation', 'Project filenames must have between 1 and 16 path segments.');
  }
  for (const segment of segments) {
    if (segment === '.' || segment === '..' || segment.includes('\0') || segment.length > MAX_SEGMENT_LENGTH) {
      throw new PlaygroundError('validation', 'Project filenames cannot contain traversal segments, NUL bytes, or segments over 100 characters.');
    }
  }
  return segments.join('/');
}

/* Validate and normalize the project file list exchanged with the
 * worker. Returns [name, content] pairs in input order. Throws
 * PlaygroundError('validation', ...) before any guest code runs. */
export function normalizeFiles(input, mainFile) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_FILES) {
    throw new PlaygroundError('validation', `Project must contain 1–${MAX_FILES} source files.`);
  }
  const seen = new Set();
  let totalBytes = 0;
  const files = input.map(file => {
    const name = safePath(file?.name);
    if (!name.endsWith('.pooria')) {
      throw new PlaygroundError('validation', `Only .pooria sources can be run (${name}).`);
    }
    if (seen.has(name)) {
      throw new PlaygroundError('validation', `Duplicate project file: ${name}`);
    }
    seen.add(name);
    if (typeof file.content !== 'string') {
      throw new PlaygroundError('validation', `Invalid source file: ${name}`);
    }
    // The C compiler reads sources as NUL-terminated text: a NUL byte
    // would silently truncate the program (validating as an empty,
    // "successful" run). Reject binary/NUL content as malformed here.
    if (file.content.includes('\0')) {
      throw new PlaygroundError('validation', `Source file ${name} contains a NUL byte and cannot be compiled (binary data is not POORIA source).`);
    }
    totalBytes += utf8ByteLength(file.content);
    if (totalBytes > MAX_SOURCE_BYTES) {
      throw new PlaygroundError('validation', 'Project source exceeds the 1 MiB execution limit.');
    }
    return [name, file.content];
  });
  const normalizedMain = safePath(mainFile || 'main.pooria');
  if (!seen.has(normalizedMain)) {
    throw new PlaygroundError('validation', `Main source not found: ${normalizedMain}`);
  }
  return files;
}

export function validateStdinText(text) {
  const value = String(text ?? '');
  if (utf8ByteLength(value) > MAX_STDIN_BYTES) {
    throw new PlaygroundError('validation', 'Program input exceeds the 256 KiB execution limit.');
  }
  return value;
}

export function validateInputLine(text) {
  const value = String(text ?? '');
  if (utf8ByteLength(value) > MAX_INPUT_LINE_BYTES) {
    throw new PlaygroundError('input-limit', 'input() line exceeds the 64 KiB execution limit.');
  }
  return value;
}
