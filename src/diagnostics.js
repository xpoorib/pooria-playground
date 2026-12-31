/* Pure parsing/classification of REAL POORIA compiler and VM output.
 *
 * The worker forwards the guest's stderr verbatim; this module turns
 * complete stderr text into structured diagnostics for the editor.
 * It never invents diagnostics: lines that do not match the upstream
 * formats are ignored here (they still appear in the console) rather
 * than being guessed at.
 *
 * Upstream formats (src/common.c diags_print, src/vm.c print_trace):
 *   <path>:<line>:<col>: error: <message>
 *   pooria: uncaught error (<kind>): <message>
 *     at <proto-or-path> (line <n>)
 */

const MAX_DIAGNOSTICS = 200;

/* Strip the playground's workspace/ preopen prefix and normalize
 * separators so guest paths compare equal to project file names. */
export function normalizeDiagnosticPath(path) {
  let normalized = String(path ?? '').replaceAll('\\', '/');
  if (normalized.startsWith('workspace/')) normalized = normalized.slice('workspace/'.length);
  return normalized;
}

export function parseDiagnostics(text) {
  const found = [];
  const seen = new Set();
  for (const rawLine of String(text ?? '').split('\n')) {
    const match = rawLine.match(/^(.+?):(\d+):(\d+):\s+(error|warning|note):\s+(.*)$/);
    if (!match) continue;
    const diagnostic = {
      file: normalizeDiagnosticPath(match[1]),
      line: Number(match[2]),
      column: Number(match[3]),
      severity: match[4],
      message: match[5].trim()
    };
    const key = `${diagnostic.file}:${diagnostic.line}:${diagnostic.column}:${diagnostic.severity}:${diagnostic.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(diagnostic);
    if (found.length >= MAX_DIAGNOSTICS) break;
  }
  return found;
}

/* Parse the VM's uncaught-error trace. Returns null when there is no
 * trace. `frames` keeps every frame as printed; `location` is the
 * first frame whose name is a source path (the module init proto is
 * named by its file path upstream), or null when only function names
 * are available -- upstream traces carry no file/column for ordinary
 * function frames, and we do not guess one. */
export function parseRuntimeTrace(text) {
  const lines = String(text ?? '').split('\n');
  let headerIndex = -1;
  let kind = null;
  let message = null;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^pooria: uncaught error \(([^)]+)\):\s?(.*)$/);
    if (match) {
      headerIndex = i;
      kind = match[1];
      message = match[2];
      break;
    }
  }
  if (headerIndex < 0) return null;
  const frames = [];
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const match = lines[i].match(/^\s+at\s+(.+?)\s+\(line\s+(\d+)\)\s*$/);
    if (!match) break;
    frames.push({ name: match[1], line: Number(match[2]) });
  }
  const located = frames.find(frame => frame.name.includes('/') || frame.name.endsWith('.pooria'));
  return {
    kind,
    message,
    frames,
    location: located
      ? { file: normalizeDiagnosticPath(located.name), line: located.line, column: 1 }
      : null
  };
}

/* A single editor diagnostic derived from a runtime trace location,
 * or null when the trace has no file location. */
export function runtimeDiagnostic(text) {
  const trace = parseRuntimeTrace(text);
  if (!trace?.location) return null;
  return {
    ...trace.location,
    severity: 'error',
    message: trace.message ? `${trace.kind}: ${trace.message}` : trace.kind,
    source: 'runtime'
  };
}

/* Classify a finished run from its exit code and complete stderr.
 * 'exited' means the program called exit(N) itself (or otherwise
 * terminated with a code but no compiler/VM error output) -- that is
 * reported distinctly instead of being mislabeled a runtime error.
 * Compilation completes before any execution, so a run that produced
 * stdout cannot be a compile error even if its stderr happens to
 * contain diagnostic-shaped lines printed by the program itself. */
export function classifyRun({ exitCode, stderrText = '', stdoutText = '' } = {}) {
  if (exitCode === 0) return 'success';
  if (typeof exitCode !== 'number') return 'error';
  if (!stdoutText && parseDiagnostics(stderrText).length > 0) return 'compile-error';
  if (/^pooria: uncaught error \b/m.test(stderrText) || /uncaught error \(/m.test(stderrText)) return 'runtime-error';
  if (/pooria: out of memory/i.test(stderrText)) return 'runtime-error';
  return 'exited';
}
