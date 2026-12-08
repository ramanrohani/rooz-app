# Roozama SEO and search launch readiness

Audit date: 8 December 2026. Base: `dd7cbdbb90a167cae868aed206000be7dc6c82b6` on `feature/multiuser-staging`. Measurements and checks below distinguish live staging, the local built Worker, and the local landing renderer.

## Baseline and public route inventory

The Worker serves `lib/public-pages.ts` as complete HTML after checking the session at `/`. The framework homepage in `app/page.tsx` serves the signed-in application when onboarding is complete. The public landing already had a single H1, navigation, feature and mode headings, a footer, a Persian RTL version, and an English LTR version. The decorative calendar illustration is CSS and is hidden from assistive technology. The baseline landing uses system fonts, inline CSS, and no application JavaScript, hydration or external stylesheet. Both versions therefore expose the hero and product copy directly in the initial response.

| Path | Guest behavior | Search policy |
| --- | --- | --- |
| `/`, `/?lang=en` | 200, public landing. With a session this path can serve the private app or redirect to onboarding. | Future production allowlist. Session responses carry noindex and the homepage is no-store. |
| `/privacy`, `/terms`, `/support`, `/data-deletion` | 200 in Persian and English. Linked from the landing footer. An extra trailing slash now redirects with 308. | Public navigation. Noindex while the owner reviews launch copy. |
| `/account`, `/login` | Account UI, including login, registration and password recovery modes. | Noindex. |
| `/account/deletion` | Public receipt-entry form. Status checks stay behind the existing receipt validation. | Noindex and no-store. |
| `/onboarding`, `/auth/continue` | Redirect guests to login in staging. | Noindex. |
| `/health`, `/api/auth/*`, provider webhooks | Operational or protocol endpoints with their existing access and validation rules. | Excluded from discovery. |
| `/api/calendar`, `/api/goals`, `/api/cycle`, `/api/google-calendar`, account and feedback APIs | Authenticated application data, apart from protocol-specific endpoints. | Excluded from discovery. |
| `/offline.html`, manifest, service worker, icons and account scripts | Public runtime resources. Offline HTML contains no account data. | Offline HTML carries noindex. Assets stay outside the sitemap. |

Live staging returned 200 for the Persian homepage and the four linked legal and support pages, 401/private/no-store for `/api/calendar`, and 404 for an unknown route and `/sitemap.xml`. Cloudflare supplied a managed `robots.txt` with general crawl access. The sampled responses lacked an X-Robots-Tag header, although the landing template already emitted a staging noindex meta tag. No CDN hit was demonstrated in the sampled headers. The live site was inspected without a session and before this change.

The baseline used an English homepage title in both languages, generic favicon SVG artwork, and a mismatch between the English canonical and its Open Graph URL. The canonical could also be switched to the future domain by an independent origin variable. It had no JSON-LD, X card or Open Graph image. The installed app and offline page used the earlier Persian brand name. The green landing palette, responsive breakpoints and decorative art remain part of the same renderer.

## Implementation

- Persian title and description cover the Jalali calendar, daily planning, tasks, goals and shared scheduling. The hero keeps its original headline and explains these capabilities in its supporting copy. The page preserves the green layout, sign-in and registration destinations and bilingual navigation. Persian headings now use natural letter spacing. Keyboard users have a skip link and both language variants retain crawlable anchors.
- Each language uses a matching canonical and Open Graph URL. Explicit `lang=fa`, tracking parameters and other query strings are omitted from canonical URLs. English uses the existing `?lang=en` convention. No query-bearing auth links are added to discovery.
- Open Graph and X summary cards reuse the existing square 512 px calendar icon with localized alt text. The landing uses the existing 192 px icon and Apple touch icon. With the approved future artwork, review `public/icons/{icon-192,icon-512,apple-touch-icon,maskable-512}.png` and the legacy `public/favicon.svg` used by the older welcome component. Preserve manifest identity, scope, theme and install asset dimensions.
- Homepage JSON-LD contains `Organization`, `WebSite` and `WebApplication`. Automated tests parse JSON and check the types, identities and URL host. An external Schema.org validator and a Google rich result test were outside the verified evidence. No eligibility for a rich result is asserted.
- The Worker adds X-Robots-Tag to staging responses, including protected APIs, redirects and 404s. The landing and legal renderers also emit robots meta. Offline HTML has both a meta tag and an asset header rule. `robots.txt` permits crawling so search engines can read noindex. The staging sitemap returns 404 and is omitted from robots. Cloudflare-managed robots can still affect the live response. Recheck effective headers and robots after an approved staging release. [Google noindex documentation](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- The production SEO policy requires `APP_ENV=production`, `AUTH_MODE=multiuser`, `APP_ORIGIN=https://roozama.ir`, `SEO_INDEXING=enabled`, and the exact HTTPS production request origin. In the policy fixture only the two homepage URLs are indexable and listed in XML. The application still deliberately rejects production multiuser mode. The launch owner must approve and implement the production application configuration and auth boundary before the Worker can publish this sitemap or serve indexable production content. Do not change the environment on the staging Worker.
- Local workerd on the built application returned the expected noindex headers and correct 200/302/308/401/404 statuses. The session-aware landing used `private, no-store`, `Vary: Cookie` and CDN no-store headers. Calendar, goals, cycle and Google Calendar all returned 401 and private no-store without a session. Public legal copy alone retains its existing five-minute cache policy. The check did not access any private records or exercise a signed-in staging session.

### Example search preview

**روزاما | تقویم شمسی، برنامه‌ریزی روزانه و مدیریت زمان**

`https://roozama.ir/`

با تقویم فارسی روزاما، برنامه‌ها، هدف‌ها و کارهای روزانه‌ات را مدیریت کن و برای برنامه‌ریزی دونفره، تقویم مشترک بساز.

Search engines select their own result title and snippet.

## Legal and owner review

The privacy policy and terms explicitly identify themselves as staging or draft text. Support links resolve from the landing page, but the support page has no owner-approved contact method. The data-deletion page describes backup retention and links to deletion follow-up and Google account permissions. Approve the terms, privacy notice, data deletion and retention wording, and support route before publishing production legal text. Account deletion availability depends on the deployment. The current Google Calendar disclosure describes OAuth Testing, requested scopes, import-only initial mode, and disconnect behavior. Have the owner confirm OAuth publication and the final user-data disclosure against the production flow. Keep Google Calendar out of public marketing until the integration is publicly available. The staging mail sender still uses the older Rooz name and staging address.

## Launch and Search Console checklist

1. Approve production multiuser operation and environment isolation, release configuration, legal content and the support contact. Keep staging noindex regardless of production state.
2. After approval, verify signed-out HTML and headers on the exact HTTPS production host, alongside authenticated no-store and unauthenticated 401 checks. Confirm duplicate hostname and HTTP handling at the edge, query canonicalization, 404s, social sharing assets, and mobile behavior.
3. Create a **Domain** property for `roozama.ir`. At the authoritative DNS provider add the exact Google-supplied `google-site-verification=…` TXT value at the root, often shown as `@`. Wait until authoritative DNS returns the record, select Verify, and retain the TXT record. A separate URL-prefix property can use the HTML tag method once the homepage is publicly reachable. Set `GOOGLE_SITE_VERIFICATION` to the tag's content value in the approved production runtime. [Search Console ownership verification](https://support.google.com/webmasters/answer/9008080)
4. Fetch `https://roozama.ir/robots.txt`, then open `https://roozama.ir/sitemap.xml` and confirm HTTP 200, XML content type, approved canonical locations, and no private routes. Submit the sitemap in Search Console using the production property. [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
5. Run URL Inspection and the live test on both homepage languages. Review page availability, crawl access, indexing allowed and the canonical. Compare the declared and Google-selected canonical once indexed. Request indexing for the approved public URLs when appropriate. [URL Inspection help](https://support.google.com/webmasters/answer/9012289)
6. Monitor Page Indexing, Sitemaps, search impressions and Core Web Vitals by device after launch. Check for accidental staging or account indexing, crawl anomalies, and private cache exposure again after edge or auth changes.

No DNS, OAuth, deployment, or external Google account settings were changed.

## Verification and measurements

Lighthouse 13.7.0 ran on clean local navigations in Microsoft Edge, using the base and candidate landing renderers with their staging robots policy. The base fixture returned a 404 for robots.txt, matching the absence of an app-managed baseline robots file. The amended fixture returned the new valid robots file. Cloudflare adds live edge behavior beyond these fixtures.

| Lab result | Mobile before | Mobile after | Desktop before | Desktop after |
| --- | ---: | ---: | ---: | ---: |
| Performance | 100 | 100 | 100 | 100 |
| Accessibility | 100 | 100 | 100 | 100 |
| Best Practices | 100 | 100 | 100 | 100 |
| SEO | 63 | 66 | 63 | 66 |
| LCP | 0.753 s | 0.987 s | 0.222 s | 0.256 s |
| CLS | 0 | 0 | 0 | 0 |
| Local server response time | 11 ms | 12 ms | 3 ms | 3 ms |
| Total blocking time | 4.5 ms | 0 ms | 0 ms | 0 ms |

The deliberate noindex causes the crawlability audit to fail for both staging builds. Landing transfer grew from approximately 12.8 kB to 16.5 kB in the fixture with uncompressed HTML and asset responses. The landing still ships 0 bytes of executable application JavaScript. JSON-LD is inline data. Social images are fetched by preview consumers and do not participate in the hero paint. LCP increased in these single runs and remained within the lab target. Local server response time does not measure Cloudflare or user-network TTFB. INP and real-user LCP/CLS were unavailable. TBT is a laboratory measure distinct from INP. [Web Vitals methodology](https://web.dev/articles/vitals)

- TypeScript, the repository ESLint check and the production build passed. ESLint reported 177 existing baseline errors and 39 warnings with zero new errors.
- Dedicated tests passed for server-rendered metadata, sitemap URLs and content type, robots directives, environment fail-closed cases, JSON-LD and social metadata. Edge automation verified keyboard skip navigation, section anchors, both language directions, footer links, and login/registration destinations while page JavaScript was disabled.
- The full test runner reported 27 passed, 15 failed at esbuild setup and one skipped. The Chromium browser runner reported one passed and nine failed at esbuild setup. The sandbox denied parent directory reads in esbuild. The WebKit runner also lacked the packaged Windows helper, so it could not verify Safari or iOS behavior.
- The existing Wrangler smoke launcher hit the same esbuild sandbox failure. Running its built bundle directly in Miniflare/workerd with isolated D1 verified staging response status, noindex headers and private-response caching. This did not exercise authenticated user workflows.
- Full-page before/after Edge screenshots were captured at 320, 375, 390, 393, 402, 430 and 1440 px. There was no horizontal overflow at any sampled width. The 390 px and 1440 px comparisons show the updated hero copy and heading letter spacing with the existing palette, illustration and navigation.
