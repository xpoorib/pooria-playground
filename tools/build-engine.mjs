import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createToolchain } from '@live-codes/clang-wasm/toolchain';
import { ENGINE_MAX_MEMORY_BYTES } from '../src/execution-limits.js';
import { parseWasmMemoryLimits } from '../src/wasm-memory.js';

const root = process.cwd();
const upstream = path.join(root, 'vendor/pooria-language');
const outputPath = path.join(root, 'public/por.wasm');
const stampPath = path.join(root, 'public/por.wasm.sha256');
const { execFileSync } = await import('node:child_process');
// The generated stdlib_gen.c includes stdlib_gen.h, which declares the
// PorStdlibEntry table. It is tracked in the vendored tree; recreate a
// minimal declaration if a checkout is missing it (the vendored
// snapshot originally lacked the file entirely, breaking clean builds).
const stdlibHeaderPath = path.join(upstream, 'src/stdlib_gen.h');
try {
  const header = await readFile(stdlibHeaderPath, 'utf8');
  if (!header.trim()) throw new Error('empty stdlib_gen.h');
} catch {
  await writeFile(stdlibHeaderPath, '#ifndef POR_STDLIB_GEN_H\n#define POR_STDLIB_GEN_H\ntypedef struct { const char *name; const char *src; } PorStdlibEntry;\nextern const PorStdlibEntry por_stdlib_sources[];\n#endif\n');
  console.log('Recreated missing src/stdlib_gen.h with the PorStdlibEntry declaration.');
}
execFileSync('python3', ['vendor/pooria-language/tools/embed.py', 'vendor/pooria-language/lib', 'vendor/pooria-language/src/stdlib_gen.c'], { stdio: 'inherit' });
const sources = [
  'src/common.c', 'src/source.c', 'src/lexer.c', 'src/type.c', 'src/parser.c',
  'src/sema.c', 'src/codegen.c', 'src/lower.c', 'src/bc.c', 'src/format.c',
  'src/verify.c', 'src/value.c', 'src/gc.c', 'src/vm.c', 'src/natives.c',
  'src/stdlib_gen.c', 'src/compile.c', 'src/fmt.c', 'src/fs.c', 'src/json.c',
  'src/binio.c', 'browser/host_stubs.c', 'browser/net_stubs.c', 'browser/web_main.c'
];
const inputFiles = [];
for (const relative of sources) {
  inputFiles.push({ path: `pooria/${relative}`, content: await readFile(path.join(upstream, relative), 'utf8') });
}
for (const entry of await readdir(path.join(upstream, 'src'))) {
  if (entry.endsWith('.h')) {
    inputFiles.push({ path: `pooria/src/${entry}`, content: await readFile(path.join(upstream, 'src', entry), 'utf8') });
  }
}
const sourcePaths = new Set(sources.map((relative) => `pooria/${relative}`));
// Hash the embedded standard-library sources directly as well as the
// generated stdlib_gen.c that contains them, so a lib/ change can
// never leave a stale stamp.
const libFingerprintParts = [];
for (const entry of (await readdir(path.join(upstream, 'lib'))).filter(name => name.endsWith('.pooria')).sort()) {
  libFingerprintParts.push(`lib/${entry}\0${await readFile(path.join(upstream, 'lib', entry), 'utf8')}`);
}
const fingerprint = createHash('sha256')
  .update(inputFiles.map(({ path: name, content }) => `${name}\0${content}`).join('\0'))
  .update(libFingerprintParts.join('\0'))
  .update(await readFile(new URL(import.meta.url)))
  .update(await readFile(path.join(root, 'package-lock.json')))
  .update('\0WASI-C11-O2-128MiB-stack8MiB-nesting2000/1500/4000-v3')
  .digest('hex');

try {
  const existing = (await readFile(stampPath, 'utf8')).trim();
  await readFile(outputPath);
  if (existing === fingerprint && process.env.FORCE_WASM_BUILD !== '1') {
    console.log('POORIA WASI engine is current.');
    process.exit(0);
  }
} catch {}

await mkdir(path.dirname(outputPath), { recursive: true });
console.log('Building the official C11 compiler + VM for wasm32-wasi...');
const toolchain = await createToolchain();
try {
  const { runtime } = toolchain;
  await runtime.ready;
  runtime.log = false;
  runtime.memfs.stdout = (chunk) => process.stdout.write(chunk);
  runtime.addWorkspaceFiles(inputFiles);
  for (const folder of ['build', 'build/objects']) {
    try { runtime.memfs.addDirectory(folder); } catch {}
  }

  const objects = [];
  // Lower nesting limits for the WASM build only: recursive descent
  // burns ~7 host frames per expression level and a JS engine's stack
  // (which counts WASM frames) overflows at ~7000 levels in V8, long
  // before the native 12000 guard. The compiler still emits its real
  // diagnostic with these limits; native builds keep upstream defaults.
  const cFlags = ['-std=c11', '-O2', '-Ipooria/src', '-Ipooria/browser', '-D_XOPEN_SOURCE=700', '-Dtmpfile=por_browser_tmpfile', '-DPOR_MAX_EXPR_DEPTH=2000', '-DPOR_MAX_BLOCK_DEPTH=1500', '-DPOR_MAX_SEMA_DEPTH=4000'];
  for (const [index, file] of inputFiles.filter(({ path: name }) => sourcePaths.has(name)).entries()) {
    const object = `build/objects/${String(index).padStart(2, '0')}.o`;
    objects.push(object);
    console.log(`  C ${file.path}`);
    await runtime.compile({
      input: file.path,
      code: file.content,
      obj: object,
      language: 'C',
      compileArgs: cFlags,
      sourceAlreadyMounted: true
    });
  }

  const wasmPath = 'build/por.wasm';
  const lld = await runtime.getModule(runtime.assetUrls.lld);
  const libraryDirectory = 'lib/wasm32-wasi';
  const compilerRuntimeDirectory = runtime.compilerConfig?.compilerRuntimeLibDir || 'lib/clang/22/lib/wasi';
  const longDoubleLinkArgs = await runtime.prepareLongDoubleLinkArgs();
  await runtime.run(
    lld,
    true,
    // 8 MiB stack: the upstream nesting guards (12000-deep expressions,
    // 10000-deep blocks) are tuned for an 8 MiB native stack. With the
    // previous 1 MiB stack, a deeply nested source overflowed the WASM
    // stack and trapped before the compiler could emit its diagnostic.
    'wasm-ld', '--export-dynamic', '--gc-sections', '-z', 'stack-size=8388608',
    '--max-memory=134217728',
    `-L${libraryDirectory}/noeh`, `-L${libraryDirectory}`,
    `${libraryDirectory}/crt1.o`, ...objects,
    ...longDoubleLinkArgs, '-lc', '-lm',
    `-L${compilerRuntimeDirectory}`, '-lclang_rt.builtins-wasm32',
    '-o', wasmPath
  );
  const wasm = Uint8Array.from(runtime.memfs.getFileContents(wasmPath));
  if (!wasm.length) throw new Error('wasm-ld produced an empty POORIA engine.');
  // Validate the module before publishing it. Do not silently ship an invalid/partial artifact.
  await WebAssembly.compile(wasm);
  const declaredMemories = parseWasmMemoryLimits(wasm);
  if (!declaredMemories.length || declaredMemories.some(memory => memory.maxPages === null || memory.maxPages * 65536 > ENGINE_MAX_MEMORY_BYTES)) {
    throw new Error(`POORIA engine memory declaration violates the ${ENGINE_MAX_MEMORY_BYTES / 1048576} MiB ceiling: ${JSON.stringify(declaredMemories)}`);
  }
  await writeFile(outputPath, wasm);
  await writeFile(stampPath, `${fingerprint}\n`);
  console.log(`Wrote ${path.relative(root, outputPath)} (${(wasm.length / 1024 / 1024).toFixed(2)} MiB, 128 MiB maximum linear memory).`);
} finally {
  toolchain.dispose();
}
