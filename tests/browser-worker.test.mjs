/* Exercises the ACTUAL browser worker module (src/worker.js) under
 * Node with minimal self/fetch stubs. This is the regression test for
 * the shipped bug where the worker built its guest filesystem without
 * the workspace/ wrapper, so every browser run failed with
 * "cannot read 'workspace/main.poorea'" while the (separately built)
 * test harness passed. The worker and the tests now share
 * src/engine-runner.js; this file additionally pins the worker's own
 * protocol, URL validation, busy reset, and engine caching. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { repoRoot } from './helpers/wasm-harness.mjs';

const wasmBytes = new Uint8Array(await readFile(path.join(repoRoot, 'public/por.wasm')));
const messages = [];
const waiters = [];
let fetchCount = 0;

globalThis.fetch = async () => {
  fetchCount += 1;
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/wasm' },
    arrayBuffer: async () => wasmBytes.slice().buffer
  };
};
globalThis.self = {
  location: { href: 'http://localhost/', origin: 'http://localhost' },
  postMessage: message => {
    messages.push(message);
    for (const waiter of [...waiters]) waiter(message);
  }
};

await import('../src/worker.js?browser-worker-sim');

function waitFor(predicate, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for worker message; got ${JSON.stringify(messages)}`)), timeoutMs);
    const check = message => {
      if (predicate(message)) {
        clearTimeout(timer);
        resolve(message);
      }
    };
    waiters.push(check);
    for (const message of messages) check(message);
  });
}

function send(data) {
  for (const waiter of [...waiters]) waiter({});
  globalThis.self.onmessage({ data });
}

test('browser worker executes a real POORIA program end to end', async () => {
  send({
    id: 1, mode: 'run', engineUrl: 'http://localhost/por.wasm',
    files: [{ name: 'main.pooria', content: 'print("from worker").\n' }],
    mainFile: 'main.pooria', stdin: ''
  });
  const done = await waitFor(m => m.id === 1 && m.kind === 'done');
  const stdout = messages.filter(m => m.id === 1 && m.kind === 'output').map(m => m.text).join('');
  assert.equal(stdout, 'from worker\n');
  assert.equal(done.status, 'ok');
  assert.equal(done.exitCode, 0);
  assert.equal(fetchCount, 1);
});

test('browser worker is reusable after completion and caches the compiled engine', async () => {
  send({
    id: 2, mode: 'check', engineUrl: 'http://localhost/por.wasm',
    files: [{ name: 'main.pooria', content: 'let be be .\n' }],
    mainFile: 'main.pooria', stdin: ''
  });
  const done = await waitFor(m => m.id === 2 && m.kind === 'done');
  assert.equal(done.status, 'ok');
  assert.equal(done.exitCode, 1);
  assert.equal(fetchCount, 1, 'engine should be fetched/compiled once per worker');
});

test('browser worker refuses a non-local engine URL', async () => {
  send({
    id: 3, mode: 'run', engineUrl: 'https://evil.example/por.wasm',
    files: [{ name: 'main.pooria', content: 'print(1).\n' }],
    mainFile: 'main.pooria', stdin: ''
  });
  const fatal = await waitFor(m => m.id === 3 && m.kind === 'fatal');
  assert.equal(fatal.code, 'engine-load');
  assert.match(fatal.message, /non-local URL/);
});

test('browser worker rejects traversal project paths as validation failures', async () => {
  send({
    id: 4, mode: 'run', engineUrl: 'http://localhost/por.wasm',
    files: [{ name: '../evil.pooria', content: 'print(1).\n' }],
    mainFile: '../evil.pooria', stdin: ''
  });
  const fatal = await waitFor(m => m.id === 4 && m.kind === 'fatal');
  assert.equal(fatal.code, 'validation');
});
