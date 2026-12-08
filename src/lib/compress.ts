/**
 * gzip for HTML responses.
 *
 * Nothing in front of this app compresses: the Node adapter doesn't, and Cloud Run's
 * frontend passes bytes through untouched. The gallery document lists every published
 * photograph, so it is several megabytes of extremely repetitive markup — exactly what
 * gzip is good at — and it is re-fetched on every navigation, including every return from
 * a photo page.
 *
 * Implementation: buffer the full response body, then compress synchronously with
 * `zlib.gzipSync`. Streaming approaches (CompressionStream, createGzip piped through a
 * TransformStream) both fail on Node 22 with Astro's SSR ReadableStream bodies:
 * - CompressionStream: produces a corrupt/empty body (ERR_CONTENT_DECODING_FAILED).
 * - createGzip + TransformStream: 'data' events fire after the controller is closed,
 *   throwing ERR_INVALID_STATE and crashing the process.
 * Pages are HTML whose size is bounded (a few hundred KB at most), so buffering is safe.
 */
import { gzipSync } from 'node:zlib';

/** True when the `Accept-Encoding` header permits gzip. Honours `q=0` (an explicit
 *  refusal) and the `*` wildcard, which is what a handful of clients send. */
export function acceptsGzip(header: string | null): boolean {
  if (!header) return false;
  let wildcard = false;
  for (const part of header.split(',')) {
    const [rawName, ...params] = part.trim().split(';');
    const name = rawName.trim().toLowerCase();
    if (name !== 'gzip' && name !== '*') continue;

    let q = 1;
    for (const param of params) {
      const [key, value] = param.trim().split('=');
      if (key?.trim().toLowerCase() === 'q') q = Number.parseFloat(value ?? '1');
    }
    if (Number.isNaN(q) || q <= 0) {
      // An explicit `gzip;q=0` is a refusal that beats a wildcard elsewhere in the list.
      if (name === 'gzip') return false;
      continue;
    }
    if (name === 'gzip') return true;
    wildcard = true;
  }
  return wildcard;
}

/** Statuses that carry no body, so there is nothing to compress. */
const BODYLESS_STATUSES = new Set([101, 204, 205, 304]);

export function shouldCompress(request: Request, response: Response): boolean {
  if (request.method === 'HEAD') return false;
  if (BODYLESS_STATUSES.has(response.status)) return false;
  if (!response.body) return false;
  if (!acceptsGzip(request.headers.get('accept-encoding'))) return false;
  // Already encoded upstream — compressing again would corrupt it.
  if (response.headers.get('content-encoding')) return false;
  // The origin asked for the bytes to be left exactly as they are.
  if (/\bno-transform\b/i.test(response.headers.get('cache-control') ?? '')) return false;
  return (response.headers.get('content-type') ?? '').toLowerCase().startsWith('text/html');
}

/**
 * Returns a gzip-encoded copy of `response` when it is HTML the client can decode, and
 * `response` itself otherwise.
 *
 * Cookies need no special handling here: Astro attaches the request's cookies to
 * whichever Response the middleware chain finally returns (`#finalize` in
 * core/middleware/astro-middleware.js), after this has run, so the new Response still
 * carries the session and cart `Set-Cookie`.
 */
export async function compressHtmlResponse(request: Request, response: Response): Promise<Response> {
  if (!shouldCompress(request, response)) return response;

  // Buffer the full body first, then compress. Streaming alternatives crash on Node 22.
  const bodyBytes = await response.arrayBuffer();
  const compressed = gzipSync(new Uint8Array(bodyBytes));

  const headers = new Headers(response.headers);
  headers.set('Content-Encoding', 'gzip');
  headers.set('Content-Length', String(compressed.byteLength));

  const vary = headers.get('vary');
  if (!vary) {
    headers.set('Vary', 'Accept-Encoding');
  } else if (vary.trim() !== '*' && !/(^|,)\s*accept-encoding\s*(,|$)/i.test(vary)) {
    headers.set('Vary', `${vary}, Accept-Encoding`);
  }

  return new Response(compressed, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
