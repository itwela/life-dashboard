/** Many pictures in one answer: for each, its place in the list asked for (4 bytes), its type (1), its size (4), then the picture. */
export const TYPES = ["image/webp", "image/jpeg", "image/png", "image/gif"];
export const MAX_PICTURES = 400;
const HEAD = 9;

export function pack(at: number, type: string, picture: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(HEAD + picture.length);
  const head = new DataView(out.buffer);
  head.setUint32(0, at);
  head.setUint8(4, TYPES.indexOf(type));
  head.setUint32(5, picture.length);
  out.set(picture, HEAD);
  return out;
}

/** Hands over each picture as soon as all of it is here. */
export async function unpack(body: ReadableStream<Uint8Array>, each: (at: number, picture: Blob) => void) {
  const reader = body.getReader();
  let held: Uint8Array[] = [];
  let size = 0;
  let need = HEAD;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    held.push(value);
    size += value.length;
    // Joined only when there is enough for something, so a large answer isn't copied over and over.
    if (size < need) continue;
    const all = new Uint8Array(size);
    held.reduce((at, part) => (all.set(part, at), at + part.length), 0);
    let from = 0;
    for (;;) {
      need = HEAD;
      if (size - from < HEAD) break;
      const head = new DataView(all.buffer, from, HEAD);
      need = HEAD + head.getUint32(5);
      if (size - from < need) break;
      each(head.getUint32(0), new Blob([all.slice(from + HEAD, from + need)], { type: TYPES[head.getUint8(4)] }));
      from += need;
    }
    held = [all.subarray(from)];
    size -= from;
  }
  if (size) throw new Error("The answer was cut short.");
}
