import { defineMiddleware } from 'astro:middleware';
import type { APIContext, MiddlewareNext } from 'astro';
import { middleware as createI18nMiddleware } from 'astro:i18n';
import { loginRedirectFor, requiresAccount } from './lib/accessGate';
import { compressHtmlResponse } from './lib/compress';
import { getDbConfig, getPublicSiteUrl } from './lib/config';
import { isForbiddenCrossOriginRequest } from './lib/csrf';
import { getDb } from './lib/db';
import { loadNavCompetitions } from './lib/navCompetitions';
import { loadHasPortfolio } from './lib/portfolioVisibility';
import { findActiveUserById, isAdmin } from './lib/users';

/** PUBLIC_SITE_URL is inlined at build time and cannot move while the process is alive, so
 *  it is parsed once. Lazily, and tolerantly: a malformed value must not take the whole app
 *  down at import time — it degrades to "no canonical origin", which leaves the
 *  forwarded-scheme rule in lib/csrf.ts doing the work on its own. */
let cachedSiteOrigin: string | undefined;
function siteOrigin(): string {
  if (cachedSiteOrigin === undefined) {
    try {
      cachedSiteOrigin = new URL(getPublicSiteUrl()).origin;
    } catch {
      cachedSiteOrigin = '';
    }
  }
  return cachedSiteOrigin;
}

/** Drops the stale session on the way out, so a revoked admin isn't left holding a
 *  cookie that keeps claiming otherwise. */
async function isStillAdmin(context: APIContext, userId: string): Promise<boolean> {
  const db = await getDb(getDbConfig());
  const current = await findActiveUserById(db, userId);
  if (current?.role === 'admin') return true;
  context.session?.delete('user');
  return false;
}

const LOCALES = ['es', 'en'] as const;
type Locale = (typeof LOCALES)[number];

function isLocale(value: string | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

// astro.config.mjs sets i18n.routing to 'manual' specifically so this can be applied
// selectively — Astro's built-in (non-manual) i18n enforcement 404s EVERY "page"-type
// route without a locale prefix project-wide, not just ones under [lang], which was
// silently 404ing the entire /admin/* panel. These options reproduce the exact
// strategy the previous `{ prefixDefaultLocale: true }` config resolved to
// (astro/dist/core/app/common.js's toRoutingStrategy: prefixDefaultLocale +
// redirectToDefaultLocale both true → "pathname-prefix-always").
const i18nMiddleware = createI18nMiddleware({
  prefixDefaultLocale: true,
  redirectToDefaultLocale: true,
  // No i18n.fallback configured (both locales are fully translated), so this is never
  // actually consulted — required by the type regardless.
  fallbackType: 'rewrite',
});

// An explicit `Promise<Response>` rather than `defineMiddleware`'s inferred type, which
// admits `void`: the wrapper below has to hand a Response to the compressor, and every branch
// here does produce one.
async function handleRequest(context: APIContext, next: MiddlewareNext): Promise<Response> {
  // CSRF, first and for every path — including /admin below, so the panel is covered by the
  // same rule as the public site. This lives here rather than in Astro's own
  // `security.checkOrigin` (switched off in astro.config.mjs) because that one compares
  // against a scheme this server cannot know behind Cloud Run's TLS termination, and so
  // rejected the one form-encoded endpoint the app has. See lib/csrf.ts for the full story.
  const { request } = context;
  if (
    isForbiddenCrossOriginRequest({
      method: request.method,
      origin: request.headers.get('origin'),
      contentType: request.headers.get('content-type'),
      forwardedProto: request.headers.get('x-forwarded-proto'),
      requestOrigin: context.url.origin,
      siteOrigin: siteOrigin(),
    })
  ) {
    // The same wording Astro used, so anything that was matching on it still does.
    return new Response(`Cross-site ${request.method} form submissions are forbidden`, { status: 403 });
  }

  const pathname = context.url.pathname;

  // The admin panel deliberately has no locale prefix — it's a single internal tool,
  // not bilingual public content — so it's excluded from i18n routing entirely rather
  // than running the i18n middleware against it.
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    // The admin app's real entry-point component lives at ADMIN_HOME_ROUTE — an
    // internal-only path that nothing ever links to directly (AdminLayout, the login
    // script, and the guard below all target bare /admin instead). Bare /admin has no
    // page file of its own: this middleware always serves ADMIN_HOME_ROUTE's content
    // for it via an internal rewrite, so the URL bar stays on /admin and there's
    // exactly one entry point into the panel, with no separate login route to guard.
    const ADMIN_HOME_ROUTE = '/admin/freshcheck9';

    if (pathname === '/admin') {
      return context.rewrite(ADMIN_HOME_ROUTE);
    }

    // Guards every other /admin PAGE. Admin Actions (`/_actions/admin.*`) are guarded
    // separately, at the action level via `defineAdminAction` in src/actions/admin.ts —
    // a raw 401/redirect distinction doesn't apply to a JSON RPC call the way it does
    // for a page navigation, so those return a 401 ActionError instead. Both paths are
    // equally unreachable without a valid session; only the shape of the rejection
    // differs.
    if (pathname !== ADMIN_HOME_ROUTE) {
      const user = await context.session?.get('user');
      // A signed-in *customer* is as unauthorized here as an anonymous visitor — the
      // public account area and the admin panel share one session, so this is a role
      // check, not a "logged in at all" check. And the role is re-read from the
      // database rather than trusted from the cookie, so a demoted or disabled admin
      // loses the panel on their next request (see findActiveUserById).
      if (!isAdmin(user) || !(await isStillAdmin(context, user!.id))) {
        return context.rewrite(ADMIN_HOME_ROUTE);
      }
    }

    return next();
  }

  // The `[lang]` file-based dynamic segment matches ANY single path segment — a literal
  // request to `/fr/gallery` would otherwise render with an unsupported locale, since
  // nothing in the route pattern itself constrains it to `es`/`en`. Centralized here
  // once, rather than repeated at the top of every `[lang]/*.astro` page.
  if ('lang' in context.params && !isLocale(context.params.lang)) {
    return new Response('Not found', { status: 404 });
  }

  // The photographs and competitions are for registered visitors. Checked before anything
  // below does work for the page, so an anonymous request costs one session read and a
  // redirect — no queries. The cookie snapshot is trusted here rather than re-read from the
  // database (unlike /admin): this is a "have you registered" gate, not a privilege check,
  // and BaseLayout already reads the same session on every page. The page itself is not
  // rendered at all for a guest, which is what keeps a photograph's URL out of the HTML
  // — but it cannot hide the image objects, which live in a world-readable storage prefix.
  const gated = requiresAccount(pathname);
  if (gated && !(await context.session?.get('user'))) {
    // The locale comes from the path, not `params`: `requiresAccount` has just confirmed the
    // first segment is a supported one, and `params.lang` is absent when no route matched.
    const redirect = context.redirect(loginRedirectFor(context.url, pathname.split('/')[1]), 302);
    // The same `private` the rendered page gets below: a guest's redirect must not be replayed
    // to a signed-in visitor by a shared cache either.
    redirect.headers.set('Cache-Control', 'private');
    return redirect;
  }

  // Start the header's competitions query now, before the page renders. Astro runs a page's
  // frontmatter to completion before its layout's even begins, so left to BaseLayout this
  // query would queue behind every one of the page's own — one more full round trip to
  // Mongo on each navigation. Only for public page GETs (the `[lang]` routes): the cart
  // toggles, `/_actions/*`, API routes and image requests all pass through here too and
  // must not each pay a query for a header they never render.
  //
  // Started before — not after — the session is known, on purpose: waiting for the session
  // would queue this behind it for every signed-in visitor. A guest simply never reads the
  // result (BaseLayout shows them a plain link), and the promise cannot reject.
  if (request.method === 'GET' && 'lang' in context.params) {
    context.locals.navCompetitions = loadNavCompetitions();
    context.locals.hasPortfolio = loadHasPortfolio();
  }

  // `i18nMiddleware`'s declared type permits returning `void` (the generic
  // MiddlewareHandler shape), which it never actually does in practice here since it
  // always either redirects/404s or delegates to `next()` — the fallback to `next()` is
  // just to satisfy that broader type, not a real runtime path.
  const result = await i18nMiddleware(context, next);
  const response = result instanceof Response ? result : await next();

  // A gated page is a per-visitor render. `private` stops any shared cache (a CDN is on the
  // README's list) from handing a signed-in render to a guest, and — unlike `no-store` —
  // leaves the browser's back/forward cache alone.
  if (gated) response.headers.set('Cache-Control', 'private');
  return response;
}

// Outermost, so it sees whatever the chain above produced — a rendered page, a rewrite to
// the admin entry point, or a redirect. Not in dev: Vite post-processes dev HTML on its
// way out, and an already-gzipped body is not something it can do that to.
export const onRequest = defineMiddleware(async (context, next) => {
  const response = await handleRequest(context, next);
  return import.meta.env.DEV ? response : compressHtmlResponse(context.request, response);
});
