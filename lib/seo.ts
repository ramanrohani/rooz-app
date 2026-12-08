export const publicPaths = ['/', '/privacy', '/terms', '/support', '/data-deletion'] as const;
export type PublicPath = typeof publicPaths[number];
export type PublicLanguage = 'fa' | 'en';

const productionOrigin = 'https://roozama.ir';
const stagingOrigin = 'https://therealraman.shop';
const indexablePaths: readonly PublicPath[] = ['/'];
export const noIndex = 'noindex, follow';

export interface SeoEnvironment {
  APP_ENV?: string;
  APP_ORIGIN?: string;
  AUTH_MODE?: string;
  SEO_INDEXING?: string;
  GOOGLE_SITE_VERIFICATION?: string;
}

export function indexingEnabled(url: URL, env: SeoEnvironment) {
  return env.APP_ENV === 'production' && env.AUTH_MODE === 'multiuser'
    && env.SEO_INDEXING === 'enabled' && env.APP_ORIGIN === productionOrigin
    && url.origin === productionOrigin;
}

export function publicUrl(origin: string, page: PublicPath, lang: PublicLanguage = 'fa') {
  return origin + page + (lang === 'en' ? '?lang=en' : '');
}

export function pageSeo(url: URL, env: SeoEnvironment, page: PublicPath, lang: PublicLanguage) {
  const enabled = indexingEnabled(url, env);
  // Use only fixed, known hosts for canonical and social URLs.
  const origin = enabled || url.origin === productionOrigin ? productionOrigin : stagingOrigin;
  const verification = env.GOOGLE_SITE_VERIFICATION;
  return {
    origin,
    canonical: publicUrl(origin, page, lang),
    robots: enabled && indexablePaths.includes(page) ? 'index, follow' : noIndex,
    verification: enabled && page === '/' && verification && /^[A-Za-z0-9_-]+$/.test(verification)
      ? verification : undefined,
  };
}

export function discoveryResponse(request: Request, env: SeoEnvironment): Response | undefined {
  const url = new URL(request.url);
  if (url.pathname !== '/robots.txt' && url.pathname !== '/sitemap.xml') return;
  const headers = { 'Cache-Control': 'no-store' };
  const enabled = indexingEnabled(url, env);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {status: 405, headers: {...headers, Allow: 'GET, HEAD'}});
  }
  const head = request.method === 'HEAD';
  if (url.pathname === '/robots.txt') {
    const sitemap = enabled ? 'Sitemap: ' + productionOrigin + '/sitemap.xml\n' : '';
    return new Response(head ? null : 'User-agent: *\nAllow: /\n' + sitemap, {
      headers: {...headers, 'Content-Type': 'text/plain; charset=utf-8'},
    });
  }
  if (!enabled) return new Response(null, {status: 404, headers});
  const entries = indexablePaths.flatMap(path =>
    (['fa', 'en'] as const).map(lang => '<url><loc>' + publicUrl(productionOrigin, path, lang) + '</loc></url>'));
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + entries.join('\n') + '\n</urlset>\n';
  return new Response(head ? null : xml, {headers: {...headers, 'Content-Type': 'application/xml; charset=utf-8'}});
}

export function siteSchema(origin: string, lang: PublicLanguage, description: string) {
  const organization = origin + '/#organization';
  const site = origin + '/#website';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {'@type': 'Organization', '@id': organization, name: 'Roozama', alternateName: 'روزاما', url: origin + '/', logo: origin + '/icons/icon-512.png'},
      {'@type': 'WebSite', '@id': site, name: 'روزاما', alternateName: 'Roozama', url: origin + '/', inLanguage: ['fa', 'en'], publisher: {'@id': organization}},
      {'@type': 'WebApplication', '@id': origin + '/#application', name: lang === 'fa' ? 'روزاما' : 'Roozama', url: origin + '/', inLanguage: ['fa', 'en'], description, applicationCategory: 'ProductivityApplication', publisher: {'@id': organization}, isPartOf: {'@id': site}},
    ],
  };
}
