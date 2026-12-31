import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDiagnostics, parseRuntimeTrace, runtimeDiagnostic, classifyRun, normalizeDiagnosticPath } from '../src/diagnostics.js';

test('parseDiagnostics extracts real compiler diagnostics and strips workspace/', () => {
  const text = 'workspace/main.pooria:3:14: error: undefined name \'Strings\'\nworkspace/helpers.pooria:1:1: warning: unused thing\n';
  assert.deepEqual(parseDiagnostics(text), [
    { file: 'main.pooria', line: 3, column: 14, severity: 'error', message: "undefined name 'Strings'" },
    { file: 'helpers.pooria', line: 1, column: 1, severity: 'warning', message: 'unused thing' }
  ]);
});

test('parseDiagnostics tolerates chunk-joined text, dedupes, and ignores non-diagnostic lines', () => {
  // Worker output chunks can split anywhere; the UI parses the JOINED
  // stderr, so a diagnostic split across chunks must still parse.
  const joined = 'garbage line\nworkspace/main.pooria:1:5: error: expected an identifier, found \'be\'\nworkspace/main.pooria:1:5: error: expected an identifier, found \'be\'\n';
  const parsed = parseDiagnostics(joined);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].line, 1);
  assert.deepEqual(parseDiagnostics(''), []);
  assert.deepEqual(parseDiagnostics('hello\nworld\n'), []);
});

test('parseDiagnostics keeps colons inside messages', () => {
  const [diag] = parseDiagnostics('workspace/main.pooria:2:3: error: cannot use "a:b" here: really\n');
  assert.equal(diag.message, 'cannot use "a:b" here: really');
  assert.equal(diag.column, 3);
});

test('normalizeDiagnosticPath normalizes separators and prefix', () => {
  assert.equal(normalizeDiagnosticPath('workspace\\sub\\x.pooria'), 'sub/x.pooria');
  assert.equal(normalizeDiagnosticPath('main.pooria'), 'main.pooria');
});

test('parseRuntimeTrace extracts kind, message, frames, and file location', () => {
  const text = 'pooria: uncaught error (fault): division by zero\n  at workspace/main.pooria (line 4)\nError: division by zero\n';
  const trace = parseRuntimeTrace(text);
  assert.equal(trace.kind, 'fault');
  assert.equal(trace.message, 'division by zero');
  assert.deepEqual(trace.location, { file: 'main.pooria', line: 4, column: 1 });
  assert.deepEqual(runtimeDiagnostic(text), {
    file: 'main.pooria', line: 4, column: 1, severity: 'error', message: 'fault: division by zero', source: 'runtime'
  });
});

test('parseRuntimeTrace reports no location for function-only frames (no guessing)', () => {
  const text = 'pooria: uncaught error (fault): call stack overflow (limit 1024)\n  at f (line 2)\n  at f (line 2)\n';
  const trace = parseRuntimeTrace(text);
  assert.equal(trace.location, null);
  assert.equal(trace.frames.length, 2);
  assert.equal(runtimeDiagnostic(text), null);
  assert.equal(parseRuntimeTrace('no error here\n'), null);
});

test('classifyRun distinguishes success, compile, runtime, exited, and unknown', () => {
  assert.equal(classifyRun({ exitCode: 0, stderrText: '' }), 'success');
  assert.equal(classifyRun({ exitCode: 1, stderrText: 'workspace/main.pooria:1:5: error: bad\n' }), 'compile-error');
  assert.equal(classifyRun({ exitCode: 1, stderrText: 'pooria: uncaught error (io): end of input\n' }), 'runtime-error');
  assert.equal(classifyRun({ exitCode: 70, stderrText: 'pooria: out of memory\n' }), 'runtime-error');
  assert.equal(classifyRun({ exitCode: 3, stderrText: '' }), 'exited');
  assert.equal(classifyRun({ exitCode: null, stderrText: '' }), 'error');
  // A program that already printed cannot be a compile error, even if
  // it prints diagnostic-shaped lines itself before exiting nonzero.
  assert.equal(classifyRun({ exitCode: 1, stdoutText: 'hi\n', stderrText: 'main.pooria:1:1: error: fake\n' }), 'exited');
});
