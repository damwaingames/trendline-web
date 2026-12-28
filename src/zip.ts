/** Unpacking a zip, which is what a spreadsheet is. Any of this can throw if it's damaged. */
import { MOST_MB, Problem } from "./files";

interface Packed {
  method: number;
  crc: number;
  /** How many bytes it takes up in the zip. */
  length: number;
  /** How many it has once it's unpacked. */
  size: number;
  at: number;
}

const PIECE = 16_384;

/** Only the list at the end always has the sizes. */
function list(zip: DataView): Map<string, Packed> {
  let end = zip.byteLength - 22;
  while (zip.getUint32(end, true) !== 0x06054b50) end -= 1;
  const found = new Map<string, Packed>();
  let at = zip.getUint32(end + 16, true);
  for (let left = zip.getUint16(end + 10, true); left; left -= 1) {
    if (zip.getUint32(at, true) !== 0x02014b50) throw new Error("It can't be unpacked");
    const length = zip.getUint16(at + 28, true);
    const name = new Uint8Array(zip.buffer, at + 46, length);
    found.set(new TextDecoder().decode(name), {
      method: zip.getUint16(at + 10, true),
      crc: zip.getUint32(at + 16, true),
      length: zip.getUint32(at + 20, true),
      size: zip.getUint32(at + 24, true),
      at: zip.getUint32(at + 42, true),
    });
    at += 46 + length + zip.getUint16(at + 30, true) + zip.getUint16(at + 32, true);
  }
  return found;
}

/** As a gzip file, the browser can unpack it and check that it isn't damaged. */
async function unpack(
  zip: DataView<ArrayBuffer>,
  { method, crc, length, size, at }: Packed,
) {
  if (size > MOST_MB.import * 1_000_000) {
    throw new Problem(`It has over ${MOST_MB.import} MB in it, which is too big.`);
  }
  if (method !== 8) throw new Error("It can't be unpacked");
  const start = at + 30 + zip.getUint16(at + 26, true) + zip.getUint16(at + 28, true);
  const before = new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255]);
  const after = new DataView(new ArrayBuffer(8));
  after.setUint32(0, crc, true);
  after.setUint32(4, size, true);
  const packed = new Uint8Array(zip.buffer, start, length);
  const gzip = new Uint8Array(await new Blob([before, packed, after]).arrayBuffer());
  // It's in small pieces, as a browser can unpack all of a big one at once.
  let next = 0;
  const pieces = new ReadableStream<BufferSource>({
    pull(controller) {
      if (next >= gzip.length) return controller.close();
      controller.enqueue(gzip.slice(next, next + PIECE));
      next += PIECE;
    },
  });
  const reader = pieces.pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts: BlobPart[] = [];
  let left = size;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return new Blob(parts).text();
    left -= value.length;
    // Its size could be wrong, and this stops it from filling the device's memory.
    if (left < 0) throw new Error("It's bigger than it says");
    parts.push(value);
  }
}

/** Gets the text of a file in it by name, or null if there isn't one. */
export function openZip(bytes: ArrayBuffer) {
  const zip = new DataView(bytes);
  const files = list(zip);
  return async (name: string) => {
    const packed = files.get(name);
    return packed ? unpack(zip, packed) : null;
  };
}
