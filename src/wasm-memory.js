/* Minimal WebAssembly binary inspection for the memory limits the
 * playground advertises. Used by the engine build (tools/) to refuse
 * publishing an engine whose declared memory maximum exceeds the
 * documented ceiling, and by tests to verify the committed engine
 * independently of any runtime buffer measurement. */

function readUleb128(bytes, offset) {
  let result = 0;
  let shift = 0;
  let position = offset;
  for (;;) {
    if (position >= bytes.length) throw new Error('truncated WASM binary');
    const byte = bytes[position++];
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (shift > 63) throw new Error('invalid WASM LEB128 value');
  }
  return { value: result, next: position };
}

/* Returns [{index, minPages, maxPages|null}] for every memory declared
 * in the module's memory section (section id 5). Throws on malformed
 * input instead of guessing. */
export function parseWasmMemoryLimits(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.length < 8 || data[0] !== 0x00 || data[1] !== 0x61 || data[2] !== 0x73 || data[3] !== 0x6d) {
    throw new Error('not a WebAssembly module (bad magic)');
  }
  let offset = 8;
  while (offset < data.length) {
    const id = data[offset++];
    const size = readUleb128(data, offset);
    offset = size.next;
    const end = offset + size.value;
    if (end > data.length) throw new Error('truncated WASM section');
    if (id === 5) {
      const count = readUleb128(data, offset);
      let position = count.next;
      const memories = [];
      for (let i = 0; i < count.value; i++) {
        const flags = readUleb128(data, position);
        position = flags.next;
        const min = readUleb128(data, position);
        position = min.next;
        let max = null;
        if (flags.value & 0x01) {
          const maxValue = readUleb128(data, position);
          position = maxValue.next;
          max = maxValue.value;
        }
        memories.push({ index: i, minPages: min.value, maxPages: max });
      }
      return memories;
    }
    offset = end;
  }
  return [];
}

export function wasmHasMemoryCeiling(bytes, maxBytes) {
  const memories = parseWasmMemoryLimits(bytes);
  if (!memories.length) return false;
  return memories.every(memory => memory.maxPages !== null && memory.maxPages * 65536 <= maxBytes);
}
