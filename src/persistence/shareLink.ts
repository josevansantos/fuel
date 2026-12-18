// A design in a link: the whole document, deflated, in the URL's fragment
// (`/simulador#desenho=…`). Browsers never send the fragment, so nothing is
// uploaded and the API does not change. Whoever opens the link needs access to
// this Fuel; for anyone else there is the .din file.

import { MAX_DESIGN_RAW_BYTES, parseDesignRaw } from '../simulator/engine/designSchema';
import type { DesignV2 } from '../simulator/ui/persistence';

const PREFIX = '#desenho=';

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // Corrupted input also fails the read below, which is the one reported.
  void writer.write(bytes as Uint8Array<ArrayBuffer>).then(() => writer.close()).catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      // A short link can inflate to gigabytes: stop instead of reading it all.
      await reader.cancel().catch(() => {});
      throw new Error('FILE_TOO_LARGE');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** The link that opens `design` in the free simulator at `origin`. */
export async function shareUrl(design: DesignV2, origin: string): Promise<string> {
  const deflated = await through(new TextEncoder().encode(JSON.stringify(design)), new CompressionStream('deflate-raw'));
  return `${origin}/simulador${PREFIX}${toBase64Url(deflated)}`;
}

export function isShareHash(hash: string): boolean {
  return hash.startsWith(PREFIX);
}

/** The design in a link's fragment, validated like an imported file. Throws when it is damaged. */
export async function designFromHash(hash: string): Promise<DesignV2> {
  const inflated = await through(fromBase64Url(hash.slice(PREFIX.length)), new DecompressionStream('deflate-raw'), MAX_DESIGN_RAW_BYTES);
  return parseDesignRaw(new TextDecoder().decode(inflated));
}
