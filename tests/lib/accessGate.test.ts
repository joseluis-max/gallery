import { describe, expect, it } from 'vitest';
import { loginRedirectFor, requiresAccount } from '../../src/lib/accessGate';
import { safeRedirectTarget } from '../../src/lib/redirects';

describe('requiresAccount', () => {
  it.each([
    '/es/gallery',
    '/en/gallery',
    '/es/gallery/',
    '/es/gallery/some-photo',
    '/en/competitions',
    '/es/competitions/ecuador-open-2025',
    '/es/portfolio',
    '/en/collections/anything',
    '/es/cart',
  ])('gates %s', (path) => {
    expect(requiresAccount(path)).toBe(true);
  });

  it.each([
    '/',
    '/es',
    '/es/',
    '/en',
    '/es/about',
    '/es/account/login',
    '/es/account/register',
    '/es/account',
    '/es/checkout/65a1b2c3d4e5f60718293a4b',
    '/es/order/65a1b2c3d4e5f60718293a4b',
    '/admin',
    '/api/download/abc',
    '/sitemap.xml',
    '/robots.txt',
  ])('leaves %s public', (path) => {
    expect(requiresAccount(path)).toBe(false);
  });

  it('does not gate a path that merely starts with a gated word', () => {
    expect(requiresAccount('/es/gallery-notes')).toBe(false);
    expect(requiresAccount('/es/cartography')).toBe(false);
  });

  it('ignores unsupported locales — the middleware 404s those before this runs', () => {
    expect(requiresAccount('/fr/gallery')).toBe(false);
  });
});

describe('loginRedirectFor', () => {
  it('sends the visitor to the sign-in page of their own locale', () => {
    expect(loginRedirectFor({ pathname: '/en/gallery', search: '' }, 'en')).toBe(
      '/en/account/login?next=%2Fen%2Fgallery',
    );
  });

  it('keeps the query string, so a filtered view survives the round trip', () => {
    expect(loginRedirectFor({ pathname: '/es/competitions', search: '?year=2025' }, 'es')).toBe(
      '/es/account/login?next=%2Fes%2Fcompetitions%3Fyear%3D2025',
    );
  });

  it('produces a target the sign-in page will accept (same-site path, not an open redirect)', () => {
    const url = loginRedirectFor({ pathname: '/es/gallery/foto', search: '?a=1&b=2' }, 'es');
    const next = new URL(url, 'https://example.test').searchParams.get('next');
    expect(safeRedirectTarget(next, '/fallback')).toBe('/es/gallery/foto?a=1&b=2');
  });
});
