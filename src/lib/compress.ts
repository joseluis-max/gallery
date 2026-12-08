/**
 * gzip for HTML responses.
 *
 * Nothing in front of this app compresses: the Node adapter doesn't, and Cloud Run's
 * frontend passes bytes through untouched. The gallery document lists every published
 * photograph, so it is several megabytes of extremely repetitive markup — exactly what
 * gzip is good at — and it is re-fetched on every navigation, including every return from
 * a photo page.
 *
 * Uses Node's `zlib.createGzip()` piped through a Web `TransformStream` adapter, rather
 * than the Web `CompressionStream` API. `CompressionStream` exists in Node 18+ but its
 * back-pressure behaviour with Astro's SSR body streams can produce a corrupt (empty or
 * truncated) gzip body — the browser then fails with ERR_CONTENT_DECODING_FAILED.
 * The zlib path is explicit and well-tested in the Node ecosystem.
 */
import { createGzip } from 'node:zlib';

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
export function compressHtmlResponse(request: Request, response: Response): Response {
  if (!shouldCompress(request, response)) return response;

  const headers = new Headers(response.headers);
  headers.set('Content-Encoding', 'gzip');
  // The length of the *uncompressed* body is now wrong, and the compressed one isn't known.
  headers.delete('Content-Length');

  const vary = headers.get('vary');
  if (!vary) {
    headers.set('Vary', 'Accept-Encoding');
  } else if (vary.trim() !== '*' && !/(^|,)\s*accept-encoding\s*(,|$)/i.test(vary)) {
    headers.set('Vary', `${vary}, Accept-Encoding`);
  }

  return new Response(response.body!.pipeThrough(nodeGzipStream()), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Wraps Node's `zlib.createGzip()` as a Web `TransformStream`. More reliable than the
 * Web `CompressionStream` API in Node, whose back-pressure handling with Astro's SSR
 * body streams can produce a corrupt or empty gzip body (ERR_CONTENT_DECODING_FAILED).
 */
function nodeGzipStream(): TransformStream<Uint8Array, Uint8Array> {
  const gz = createGzip();
  let _ctrl: TransformStreamDefaultController<Uint8Array>;

  gz.on('data', (chunk: Buffer) => _ctrl.enqueue(new Uint8Array(chunk)));
  gz.on('error', (err: Error) => _ctrl.error(err));

  return new TransformStream({
    start(controller) {
      _ctrl = controller;
    },
    transform(chunk) {
      gz.write(chunk);
    },
    flush() {
      return new Promise<void>((resolve, reject) => {
        gz.on('finish', resolve);
        gz.on('error', reject);
        gz.end();
      });
    },
  });
}
