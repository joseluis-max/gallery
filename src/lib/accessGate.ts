/**
 * Which public pages need a signed-in account.
 *
 * The photographs and competitions are for registered visitors only. This is deliberately a
 * pure function over the pathname so the rule is testable without an Astro runtime and the
 * middleware stays a two-line caller.
 *
 * Gated: the gallery (grid and photograph pages), competitions, the portfolio, collections
 * (a redirect to the portfolio) and the cart — every one of them renders photographs.
 *
 * Deliberately NOT gated:
 *  - the home page and About, which are the site's public face (home shows a sign-in
 *    teaser instead of photographs for a guest — see `[lang]/index.astro`);
 *  - `account/*`, or nobody could ever sign in;
 *  - `checkout/*` and `order/*`, which are reached by an order id that is its own
 *    capability (old guest orders must stay reachable from the link in their email) and
 *    which enforce `canViewOrder` themselves.
 *
 * This hides pages, not image bytes: the watermarked derivatives live in a world-readable
 * storage prefix, so someone who already holds an image URL can still fetch it. See the README.
 */
const GATED_SEGMENTS = new Set(['gallery', 'competitions', 'portfolio', 'collections', 'cart']);

const LOCALES = new Set(['es', 'en']);

export function requiresAccount(pathname: string): boolean {
  const [lang, section] = pathname.split('/').filter(Boolean);
  if (!lang || !LOCALES.has(lang) || !section) return false;
  return GATED_SEGMENTS.has(section);
}

/**
 * Where a visitor without an account is sent. The sign-in page already honours `?next=`
 * (and filters it through `safeRedirectTarget`), so the visitor lands back on the page they
 * asked for once they have signed in or registered.
 */
export function loginRedirectFor(url: Pick<URL, 'pathname' | 'search'>, lang: string): string {
  return `/${lang}/account/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`;
}
