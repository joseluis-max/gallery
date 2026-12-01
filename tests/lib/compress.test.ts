import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { acceptsGzip, compressHtmlResponse, shouldCompress } from '../../src/lib/compress.ts';

/** `init.headers` is merged over the default content type rather than replacing it — an
 *  object spread of `init` after `headers` would drop `content-type`, and every test below
 *  would then "skip compression" for the wrong reason. */
function htmlResponse(body = '<html>'.padEnd(5000, 'x'), init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(body, {
    status: init.status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers },
  });
}

function gzipRequest(method = 'GET', acceptEncoding = 'gzip, deflate, br'): Request {
  return new Request('https://example.test/es/gallery', { method, headers: { 'accept-encoding': acceptEncoding } });
}

describe('acceptsGzip', () => {
  it('accepts gzip among other encodings, and the wildcard', () => {
    expect(acceptsGzip('gzip')).toBe(true);
    expect(acceptsGzip('br, gzip;q=0.8')).toBe(true);
    expect(acceptsGzip('*')).toBe(true);
  });

  it('refuses when the header is absent, lacks gzip, or sets q=0', () => {
    expect(acceptsGzip(null)).toBe(false);
    expect(acceptsGzip('')).toBe(false);
    expect(acceptsGzip('br, deflate')).toBe(false);
    expect(acceptsGzip('gzip;q=0')).toBe(false);
  });

  it('lets an explicit gzip refusal beat a wildcard', () => {
    expect(acceptsGzip('*, gzip;q=0')).toBe(false);
    expect(acceptsGzip('gzip;q=0, *')).toBe(false);
  });
});

describe('shouldCompress', () => {
  it('compresses HTML for a client that accepts gzip', () => {
    expect(shouldCompress(gzipRequest(), htmlResponse())).toBe(true);
  });

  it('skips HEAD requests, bodyless statuses, and responses with no body', () => {
    expect(shouldCompress(gzipRequest('HEAD'), htmlResponse())).toBe(false);
    expect(shouldCompress(gzipRequest(), new Response(null, { status: 304, headers: { 'content-type': 'text/html' } }))).toBe(false);
    expect(shouldCompress(gzipRequest(), new Response(null, { status: 200, headers: { 'content-type': 'text/html' } }))).toBe(false);
  });

  it('skips non-HTML and already-encoded responses', () => {
    expect(shouldCompress(gzipRequest(), new Response('{}', { headers: { 'content-type': 'application/json' } }))).toBe(false);
    expect(shouldCompress(gzipRequest(), new Response('x', { headers: { 'content-type': 'image/webp' } }))).toBe(false);
    expect(shouldCompress(gzipRequest(), htmlResponse('x', { headers: { 'content-encoding': 'br' } }))).toBe(false);
  });

  it('skips when the client does not accept gzip, or the origin said no-transform', () => {
    expect(shouldCompress(gzipRequest('GET', 'br'), htmlResponse())).toBe(false);
    expect(shouldCompress(gzipRequest(), htmlResponse('x', { headers: { 'cache-control': 'no-transform' } }))).toBe(false);
  });
});

describe('compressHtmlResponse', () => {
  it('returns a gzip body that decodes back to the original markup', async () => {
    const original = '<main>' + '<a href="/es/gallery/x">tile</a>'.repeat(500) + '</main>';
    const out = compressHtmlResponse(gzipRequest(), htmlResponse(original));

    expect(out.headers.get('content-encoding')).toBe('gzip');
    const bytes = Buffer.from(await out.arrayBuffer());
    expect(bytes.length).toBeLessThan(original.length / 4);
    expect(gunzipSync(bytes).toString('utf-8')).toBe(original);
  });

  it('drops the stale Content-Length and adds Vary: Accept-Encoding, merging with an existing Vary', () => {
    const plain = compressHtmlResponse(gzipRequest(), htmlResponse('x', { headers: { 'content-length': '1' } }));
    expect(plain.headers.get('content-length')).toBeNull();
    expect(plain.headers.get('vary')).toBe('Accept-Encoding');

    const merged = compressHtmlResponse(gzipRequest(), htmlResponse('x', { headers: { vary: 'Cookie' } }));
    expect(merged.headers.get('vary')).toBe('Cookie, Accept-Encoding');

    const already = compressHtmlResponse(gzipRequest(), htmlResponse('x', { headers: { vary: 'accept-encoding' } }));
    expect(already.headers.get('vary')).toBe('accept-encoding');
  });

  it('keeps the status, status text and every other header, including Set-Cookie', () => {
    const headers = new Headers({ 'content-type': 'text/html' });
    headers.append('set-cookie', 'astro-session=abc; Path=/; HttpOnly');
    headers.append('set-cookie', 'other=1; Path=/');
    const out = compressHtmlResponse(gzipRequest(), new Response('<p>hi</p>', { status: 404, statusText: 'Not Found', headers }));

    expect(out.status).toBe(404);
    expect(out.statusText).toBe('Not Found');
    expect(out.headers.getSetCookie()).toEqual(['astro-session=abc; Path=/; HttpOnly', 'other=1; Path=/']);
  });

  it('hands back the very same response when it should not be compressed', () => {
    const json = new Response('{}', { headers: { 'content-type': 'application/json' } });
    expect(compressHtmlResponse(gzipRequest(), json)).toBe(json);
  });
});
