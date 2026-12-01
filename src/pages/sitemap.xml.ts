import type { APIRoute } from 'astro';

export const prerender = false;

const LOCALES = ['es', 'en'] as const;

// Only the pages a visitor without an account can actually open. The gallery, every
// photograph, the competitions and the portfolio need an account (see lib/accessGate.ts) —
// a crawler following those URLs would just be bounced to the sign-in page, and listing them
// would advertise photograph slugs to anyone who reads a sitemap.
const STATIC_PATHS = ['', 'about'];

export const GET: APIRoute = async ({ site, url }) => {
  const base = (site ?? new URL(url.origin)).toString().replace(/\/$/, '');

  const urls: string[] = [];
  for (const locale of LOCALES) {
    for (const path of STATIC_PATHS) {
      urls.push(`${base}/${locale}/${path}`.replace(/\/$/, '/'));
    }
  }

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((loc) => `  <url>\n    <loc>${loc}</loc>\n  </url>`).join('\n')}
</urlset>
`;

  return new Response(body, { headers: { 'Content-Type': 'application/xml' } });
};
