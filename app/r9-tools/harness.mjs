// Headless simulator harness: runs the repo's sim.worker.ts in Node.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const L = new URL('../src/lib/', import.meta.url).pathname;
globalThis.ImageData = class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
const wasm = readFileSync(L + '../../public/pocket.wasm');
globalThis.fetch = async () => ({ arrayBuffer: async () => wasm });
let sink = null;
globalThis.self = { postMessage: (m) => sink && sink(m) };
await import(L + 'sim.worker.ts');
export async function trial(code, { seed = 7, full = true } = {}) {
  const msgs = [];
  sink = (m) => msgs.push(m);
  self.onmessage({ data: { root: 'x', code, font: new Uint8Array(0), test: true, saved: {}, seed, full } });
  for (let i = 0; i < 800 && !msgs.some((m) => m.passed || m.error); i++) await new Promise((r) => setTimeout(r, 25));
  const end = msgs.find((m) => m.passed || m.error);
  return { error: end?.error, stats: end?.passed ? end : undefined, frames: msgs.filter((m) => m.image).map((m) => m.image) };
}
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
export function png(frames, path) {
  const w = 240 * frames.length, h = 320, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; frames.forEach((f, i) => { for (let x = 0; x < 240; x++) { const s = (y * 240 + x) * 4, d = y * (w * 3 + 1) + 1 + (i * 240 + x) * 3; raw[d] = f.data[s]; raw[d + 1] = f.data[s + 1]; raw[d + 2] = f.data[s + 2]; } }); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
