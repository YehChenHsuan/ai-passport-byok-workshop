import { readFileSync } from 'node:fs';
const mod = new WebAssembly.Module(readFileSync('public/pocket.wasm'));
const exports = new Set(WebAssembly.Module.exports(mod).map((x) => x.name));
for (const name of ['run', 'keys', 'observed', 'asyncify_start_rewind'])
  if (!exports.has(name)) throw Error('Missing WASM export ' + name);
