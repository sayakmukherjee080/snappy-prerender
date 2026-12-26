# snappy-prerender agent guide

Instructions for coding agents adding, configuring or maintaining `snappy-prerender`.

`snappy-prerender` is a build-time static prerenderer for existing single-page apps. It serves a built SPA, opens each route in a real browser, waits for the app to settle, and writes static HTML per route. The client bundle still loads and hydrates normally. It is not an SSR framework and does not run at request time.

## Quick setup

1. Confirm the project is a client-rendered SPA using Vite, Create React App or another static build output. Do not add this to SSR-first apps such as Next.js, Astro, Nuxt or SvelteKit server output unless the user specifically asks to prerender a client-only part.
2. Install the package:

```sh
npm install --save-dev snappy-prerender
```

`inlineCss: 'critical'` also needs the optional peer dependency:

```sh
npm install --save-dev beasties
```

3. Inspect the project before writing config: build tool and output directory, framework, public base path, public site URL, route list or crawl entry point, dynamic routes requiring API data, authenticated routes, whether the app already writes metadata, and the target platform/browser. Check Blood Browser platform support; `browser: 'auto'` falls back to Chrome or Edge on unsupported platforms or startup failure, and use `browser: 'chrome'` when full Chromium behavior is required.
4. Wire prerendering using one of these integrations:
   - **Vite:** import `snappy` and add `snappy(options)` to `plugins` after the framework plugin in `vite.config.js`. It runs during the client build and uses Vite's resolved output directory and base.
   - **CLI after any build:** run `npx snappy-prerender dist` (replace `dist` with the real output directory).
   - **Create React App:** add `"postbuild": "snappy-prerender build"` beside `react-scripts build`.
   - **Programmatic:** `import { prerender } from 'snappy-prerender/core'` and `await prerender(options)`.
   - **Guided setup:** `npx snappy-prerender init` detects Vite/CRA and writes `snappy.config.js`. It also imports a legacy `reactSnap` block from `package.json` and reports ignored keys.
5. Create `snappy.config.js` with only the needed options. The CLI auto-loads it, accepts `--config <file>`, and lets explicit CLI flags override config values. An async config function receives no arguments and may fetch routes before returning options.
6. Run a dry run first, then the real build:

```sh
npx snappy-prerender dist --dry-run
npx snappy-prerender dist
```

7. Check the exit code, generated files, `report.errors`, `report.verification`, and `report.audit`. A failed render fails the run by default. Enable stricter gates below only when compatible with the app.

Minimal reusable config:

```js
// snappy.config.js
export default {
  sourceDir: 'dist',
  base: '/',
  include: ['/'],
  crawl: true,
  metadata: {
    siteUrl: 'https://example.com',
    siteName: 'Example',
    titleTemplate: '%s | Example',
    defaultTitle: 'Example',
    trailingSlash: 'preserve',
  },
  ogTags: true,
  ogImages: {
    width: 1200,
    height: 630,
    format: 'png',
    directory: 'og',
  },
};
```

Requirements: Node.js `>=22.12.0`; ESM package; `browser: 'auto'` tries Blood Browser first on Linux x64 with AVX2 or arm64 (Armv8.2 with dot product) with glibc 2.28+, or macOS 15+ on Apple silicon, then falls back to installed Chrome or Edge, Playwright-managed Chromium, a cached Chrome for Testing build or a one-time Chrome for Testing download. Other platforms need Chrome or Edge installed or permission for that download. Blood Browser's launcher runs under the current Node, replacing itself with the native program on Node 22.15+ or 23.11+ and forwarding signals on older Node versions. The package is plain JavaScript with JSDoc types, not TypeScript.

## Capabilities and configuration

### Rendering and routes

- `sourceDir` (`dist`): built app directory containing `index.html`.
- `destination` (`null`): copy the build to another directory and write there. Source stays untouched.
- `cleanDestination` (`false`): empty the destination before copying.
- `base` (`/`): public base path; must match the deployment path.
- `include` (`['/']`), `exclude` (`[]`): route seeds and output allowlist/denylist. Strings match exactly; strings ending in `*` match prefixes; RegExp is supported.
- `crawl` (`true`): follow same-origin links. `maxDepth` (`null`): crawl depth limit; `0` renders seeds only. `maxRoutes` (`null`): cap routes and fail/truncate with `truncated.droppedRoutes`.
- `routePriority` (`[]`): deterministic route ordering; enables deterministic breadth-first waves with `maxRoutes`.
- `routesFile` (`null`): text or JSON route seeds. `routesFromSitemap` (`null`): local path or URL sitemap seed source.
- `notFoundRoute` (`/404`): emitted as `404.html` with a `noindex` robots meta.
- `flatOutput` (`false`): write `about.html` instead of `about/index.html`.
- `saveAs` (`html` | `png` | `jpeg`): screenshots per route instead of HTML; verification and drift are skipped.
- `dryRun` (`false`): render and report without writing output or reports.
- `pruneStaleRoutes` (`false`): delete files listed by the previous `.snappy-manifest.json` that this run no longer writes.
- `routeOverrides` (`[]`): ordered per-route overrides; keys: `match`, `timeout`, `waitFor`, `readySelector`, `readyFlag`, `crawl`, `storageState`, `hydration`, `framework`, `incremental`. Later matches win; `match` accepts a string or RegExp.
- `transformHtml` (`null`): sync/async function run after minification and before preload/CSP injection; receives `(html, { route, file, stats, config })` and returns a string, `null` or `undefined`.

### Readiness, browser and deterministic builds

- Readiness: `readyFlag` (`__prerenderReady`), `readySelector` (`null`), `waitFor` (`null`), `quietPeriod` (`500` ms), `timeout` (`30000` ms), `scrollToBottom` (`false`), `scrollStepDelay` (`100` ms).
- App root: `container` (`null`) accepts `#root`, `#app`, `#__next` by default; a configured selector that matches nothing fails the route.
- Browser and sessions: `browser` (`auto` | `blood` | `chrome` | `msedge` | `chromium` | executable path). `auto` tries Blood Browser, then `chrome`, `msedge`, Playwright-managed Chromium, cached Chrome for Testing, then a Chrome for Testing download. Explicit choices never fall back: `blood` tries Blood only, `chrome` and `msedge` only use that channel, `chromium` only uses Playwright-managed Chromium, and a path launches that executable. Set `browser: 'chrome'` to opt out of Blood Browser. Blood launch uses CDP with pinned `@context-dot-dev/blood-browser` `0.1.1` and `playwright-core` `1.66.1`, an ephemeral loopback port, a random bearer token passed only in the child environment (never in CLI arguments or logs) and `--allow-private-networks` so it can reach the local prerender server; TLS validation stays on unless `ignoreHTTPSErrors: true`; child processes are stopped on failure and closed with the browser. Blood Browser is pre-alpha with incomplete JavaScript, layout and CDP support, no audio/video and unaudited TLS; it supports Linux x64 with AVX2 or arm64 (Armv8.2 with dot product) with glibc 2.28+ and macOS 15+ arm64 only, so Windows, Intel Macs and Alpine/musl fall back to Chrome/Edge under `auto`. `browserDownload` (`true`), `browserDownloadHash` (`null`), `browserDownloadVersion` (`null`), `browserArgs` (`[]`; warns and has no effect with explicit `browser: 'blood'`) and `headless` (`true`; `headless: false` is Chrome-only) apply only to Chrome launch paths. Context options: `ignoreHTTPSErrors` (`false`), `viewport` (`1280x720`), `userAgent` (`SnappyPrerender`; set `null` for browser default), `storageState` (`null`; Playwright storage-state file for authenticated routes; never publish personal data).
- Fetch timing and retries: `concurrency` (derived from CPU, capped at 8), `retries` (`0`), `retryDelay` (`500` ms), `traceOnError` (`false`; Playwright trace under `snappy-traces/`).
- Determinism: `freezeTime` (`false`; `true` uses `SOURCE_DATE_EPOCH` or run start; accepts ISO string or epoch ms), `timezone` (`null`), `randomSeed` (`null`), `freezeAnimations` (`true`). Fixed clock exposes `window.__SNAPPY_NOW__` and `window.__SNAPPY_NOW_ISO__`; `performance.now()` and `crypto.randomUUID()` are not patched.
- `serveCmd` (`null`): command that starts an app server instead of static serving; requires `url` (origin without a path) and uses `serveCmdTimeout` (`30000` ms) plus `shutdownTimeout` (`5000` ms). `base` still controls the sub-path.

### Captured state and runtime output

- `cacheAjaxRequests` (`false`): expose same-origin JSON responses during hydration at `window.snapStore?.[requestPath]`; `maxCachedBytes` (`5242880`) caps each cached response.
- `window.snapSaveState()`: app returns serializable state; it is injected as globals before the first script.
- `captureRuntimeStyles` (`true`): copy CSSOM-only rules and constructable stylesheets into `<style>` tags. Shadow DOM is not captured.
- `captureFormState` (`true`): sync `checked` and `selected` attributes; `input.indeterminate` is not captured.
- `removeBlobs` (`true`): drop dead `blob:` stylesheet links.
- `removeAttributes` (`[]`): attribute names or RegExp values stripped from output; use for volatile runtime attributes such as `data-menu-id`.
- `removeScriptTags` (`false`), `removeStyleTags` (`false`), `asyncScriptTags` (`false`): output tag surgery. `removeStyleTags` is incompatible with `inlineCss: 'inline'` or `true`.
- `data-prerender-remove`: mark elements the app should omit from written HTML.

### CSS, preloads and CSP

- `inlineCss` (`false` | `true` | `'inline'` | `'critical'`): inline same-origin stylesheets, or use optional `beasties` for critical CSS and deferred stylesheet swapping. `criticalCssPreload` (`'media'`, or `false` or swap modes `body`/`media`/`swap`/`swap-high`/`swap-low`/`js`/`js-lazy`).
- `minifyHtml` (`false`; boolean or html-minifier-terser options), `minifyCss` (`false`; boolean or clean-css options, also applies to inlined CSS).
- `preconnectThirdParty` (`true`): add preconnect hints for third-party origins the page contacts, including blocked origins.
- `preloadImages` (`false`): preload same-origin images. `preloadLinks` (`false`): inject modulepreload, font preload with content type, and LCP image hints. `preloadManifest` (`false`): write `preload-manifest.json` with per-route `Link` headers; `ignoreForPreload` (`['service-worker.js']`).
- `csp` (`off` | `strict` | `hash`): `strict` uses `script-src 'self'` and externalises captured state and SEO locale scripts; `hash` adds a meta policy with SHA-256 hashes for inline scripts/styles and implies `externalScripts: true` plus no CSS swap handler. `externalScripts` (`false`) can be set directly. Existing CSP meta is kept and warned about. CSP cannot hash `style=""` attributes or inline event handlers.
- `stripBuildOriginMetadata` (`true`): remove canonical/social tags pointing at the temporary prerender server; `failOnBuildOriginMetadata` (`false`) gates leftovers.

### Metadata, `Head` and Open Graph

- `metadata` supplies site defaults: `siteUrl` (origin without path; required for canonical/OG/sitemap and absolute `llmsTxt` links), `siteName`, `titleTemplate` (`%s` placeholder), `defaultTitle`, `defaultImage`, `trailingSlash` (`preserve` | `always` | `never`), `base` (optional override for absolute metadata URLs).
- `snappy-prerender/head` exports `Head` for React (optional peer dependency), plus `setHead(id, props)` and `clearHead(id)` for other frameworks. `Head` props include `title`, `defaultTitle`, `titleTemplate`, `description`, `robots`, `canonical`, `image`, `images`, `type`, `siteName`, `locale`, `alternateLocales`, `lang`, `dir`, `structuredData`, `alternates`, `extra`, `tags`, `htmlAttributes`, `bodyAttributes`, `titleAttributes`, `openGraph`, `twitter` and `onChangeClientState`. It updates the live head on client navigation; React 19 hoisted metadata is adopted instead of duplicated. `openGraph: false`/`twitter: false` disable those families for that `Head`.
- `ogTags` (`false` by default; `true` or `{ enabled, twitter, type, image, include, exclude }`): prerender-time fallback that fills missing `og:title`, `og:description`, `og:type`, `og:url`, `og:site_name`, `twitter:title`, `twitter:description` and `twitter:card` from each route's final title, description, canonical/route URL and metadata defaults. `type` defaults to `website`; accepts string or async callback `({ route, meta, url, config }) => string`. `image` accepts string/path/URL or async callback `({ route, meta, url, type, config }) => string | null`; when omitted, `metadata.defaultImage` is the fallback. Existing app tags always win. `data-snappy-og="generated"` marks package tags so reruns replace them safely. Set `twitter: false` to skip Twitter tags. `include`/`exclude` filter routes. Requires `metadata.siteUrl`.
- `ogImages` (`false` by default; `true` or `{ enabled, template, width, height, format, quality, directory, include, exclude, data, style }`): renders one template-based Open Graph card per route during the same browser pool write phase. Defaults: `1200x630`, `format: 'png'` (`png` | `jpeg`), `quality: 90` for JPEG, `directory: 'og'`, empty include/exclude. Enabling `ogImages` implies `ogTags` unless you set `ogTags` yourself (`ogTags: false` with `ogImages` is rejected). Routes with an explicit `og:image` keep it and no card is rendered. Generated files map by route (`/` -> `og/index.png`, `/docs` -> `og/docs.png`, `/blog/post` -> `og/blog/post.png`; JPEG uses `.jpg`), and the injector writes `og:image`, `og:image:width`, `og:image:height`, `og:image:alt`, `twitter:image`, `twitter:image:alt`, and `twitter:card=summary_large_image`. Explicit `og:image` also fills missing `twitter:image`.
- `ogImages.style`: `background`, `foreground`, `muted`, `accent`, `fontFamily`, `logo`. `logo` accepts local `.png/.jpg/.jpeg/.gif/.webp/.svg/.avif`, absolute `http(s)` URL or `data:image/...`; local files are inlined as data URLs. `template` is a custom HTML file path; otherwise the built-in card layout is used. Custom templates support `{{title}}`, `{{description}}`, `{{siteName}}`, `{{url}}`, `{{route}}`, `{{type}}`, `{{locale}}`, `{{logo}}`, `{{background}}`, `{{foreground}}`, `{{muted}}`, `{{accent}}`, `{{fontFamily}}`, `{{width}}`, `{{height}}` and fields returned by `data`; all tokens are HTML-escaped. `data` receives `{ route, meta, url, type, title, description, siteName, config }` and returns extra/overridden primitive fields.
- Relative `template` and local logo paths resolve from the config file directory for the CLI and from cwd for programmatic calls. In dry-run, planned card files are reported with `status: 'dry-run'`. `saveAs` image output skips OG tags/cards. Cards are restored by the incremental cache; changing template or local logo hashes invalidates the scope.
- Without any image, image tags are omitted rather than pointing at a broken URL and `twitter:card` is `summary`.

### Localization

- `locales` (`null`): `{ mode: 'path' | 'single', default, active, xDefault, hreflang, list }`. Locale entries support `code`, `prefix`, `url`, `htmlLang`, `dir`, `ogLocale`, `locale`, `timezone`, `routes` (translated path map), `storageState`, `cookies`, `localStorage`. Path mode emits canonical, `og:locale`/alternates, self/alternate/`x-default` hreflang links and sitemap `xhtml:link` entries. Single mode selects one active locale per build; per-locale `url` supplies separate deployment origins. Requires `metadata.siteUrl` for hreflang/sitemap absolute URLs.
- `seoLocale` (`null`): seeds a cookie/localStorage/`navigator.language` locale for render and verification; options `code`, `source` (`localStorage` | `cookie` | `both`), `value`, `localStorageKey`, `cookie` (`name`, `path`, `domain`, `sameSite`, `secure`, `maxAge`), `seedRender`, `seedVerification`, `inject`, `overwrite`, `navigator`, `htmlLang`, `forceHtmlLang`, `dir`, `routes`. It injects a small bootstrap for visitors; `inject: true` conflicts with `removeScriptTags`. It does not create crawlable locale URLs by itself.

### Discovery, audit, drift and reports

- `sitemap` (`false`): write `sitemap.xml` from indexable routes and add a `Sitemap:` line to existing `robots.txt`; needs `metadata.siteUrl`.
- `imageSitemap` (`false`): include same-origin page images in the sitemap.
- `sitemapLastmod` (`false`): add `lastmod` from drift baseline; requires `drift: true` and `sitemap: true`.
- `llmsTxt` (`false`; `true` or `{ enabled, file, title, description, include, exclude, maxRoutes }`): write an AI-crawler route index from rendered pages. Default `file: 'llms.txt'`. Skips noindex/404 pages and duplicate routes. `report.llmsTxt` records routes/sections/URLs.
- `audit` (`true`): report internal links, metadata, headings, canonical/hreflang, sitemap, orphan pages and CSP issues. `auditIgnoreLinks` (`[]`); `failOnAuditError` (`false`). Disable with `--no-audit`.
- `reportPath` (`null`): write versioned JSON report with route/file/verification/audit/drift/artifact data. Credentials and storage-state paths are redacted; URLs are reduced to origin/path. `logLevel` (`info` | `error` | `warn` | `debug` | `silent`).
- `drift` (`false`): compare current pages with a baseline; `baselinePath` (`.snappy-baseline.json`, keep outside output directory), `failOnDrift` (`false`, `true`, or array of `added`, `removed`, `moved`, `changed`, `html-only`, `status-changed`). First complete run creates the baseline; failed/truncated runs do not update it.
- `pruneStaleRoutes`: see Rendering and routes.

### Assets and network

- `blockThirdParty` (`false`): abort third-party requests; leave off for CMS/API-driven pages. `allowedHosts` (`[]`) lets listed third-party hosts through when blocking.
- `vendorAssets` (`false`; object `{ enabled, hosts, types, maxBytes, onError, failOnExternalAssets }` or host array): download and localize CSS, fonts, images and scripts from allowlisted hosts into `snappy-assets/`. `types` defaults `['css', 'font', 'image']` (may include `'script'`), `maxBytes` `10485760`, `onError` (`warn` | `fail`), `failOnExternalAssets` (`false`). Cached and restored by incremental builds.

### Incremental builds

- `incremental` (`false`; `true`, `'revalidate'`, `'trust'` or `{ enabled, mode, cachePath, maxAge, lockTimeout, exclude, data }`): reuse unchanged route output across builds. `true`/`'revalidate'` checks API data and vendored assets; `'trust'` skips those checks. `cachePath` default `.snappy-cache.json` (must stay outside source and output directories), `maxAge` null, `lockTimeout` 0, `exclude` [], `data.hosts` [] and `data.maxBytes` 5242880. Writes an atomic content-addressed cache plus lock handling for concurrent builds; stores HTML, generated state/locale scripts and generated Open Graph cards; invalidates on output/config/scope changes, template/logo changes and API/vendored-asset changes.
- `reuseVerificationContext` (`false`): shares a verification context per worker; only use for stateless apps.

### Verification and failure gates

- `verify` (`true`): after writing, reload each route with the real client bundle and classify boot as `hydrated`, `re-rendered`, `undetected` or `unknown`. `verifyChangedOnly` (`false`) skips unchanged HTML; `framework` (`auto` | `react` | `vue` | `svelte` | `preact` | `angular` | `solid` | `lit` | `ember`) selects framework markers/mismatch patterns; Solid must be explicit.
- `hydration` (`{ allowRerender: [], skip: [] }`): per-route patterns. `allowRerender` keeps re-render mode and ignores hydration errors; `skip` omits verification. `routeOverrides[].hydration` (`'strict'` | `'allow-rerender'` | `'skip'`) wins over global lists.
- Failure gates/defaults: `failOnError` (`true`), `failOnEmptyPage` (`true`), `failOnPageError` (`false`), `failOnConsoleError` (`false`), `failOnFailedRequest` (`false`), `failOnDuplicateContent` (`false`), `failOnHydrationError` (`false`), `failOnRerender` (`false`), `failOnUndetected` (`false`), `failOnVerificationError` (`false`), `failOnBuildOriginMetadata` (`false`), `failOnAuditError` (`false`), `failOnDrift` (`false`). Hydration/errors are report-only unless their gate is enabled; a route with no app content fails by default.
- `routeOverrides` can also set `timeout`, `waitFor`, `readySelector`, `readyFlag`, `crawl`, `storageState`, `framework`, `incremental` per route.

### CLI reference

Run `npx snappy-prerender --help` for the authoritative list. Common flags:

```sh
npx snappy-prerender dist
npx snappy-prerender init
npx snappy-prerender dist --dry-run --log-level debug
npx snappy-prerender dist --include /,/about,/blog/*
npx snappy-prerender dist --max-routes 200 --concurrency 4
npx snappy-prerender dist --sitemap --llms-txt --report report.json
npx snappy-prerender dist --og-tags --og-images
npx snappy-prerender dist --og-images --og-image-template og/card.html --og-image-width 1200 --og-image-height 630 --og-image-format png --og-image-dir og
npx snappy-prerender dist --incremental --incremental-cache .cache/snappy.json
npx snappy-prerender dist --drift --fail-on-drift-status removed,changed
npx snappy-prerender dist --csp strict --fail-on-hydration-error
```

CLI flags only override config values when passed; `--config` selects a config file. `--yes` accepts wizard defaults and `--force` replaces an existing config.

### Framework notes

Validated matrix: React 16.8–19.2, Vue 3.0–3.5.44, Svelte 3.29–5.57.3, Preact 10.5.4–11.1.1, Angular 10.1.6–22.2.4, Solid 0.20.3–1.9.18, Lit lit-html 1.3.0–3.3.3, Ember 3.22–7.3, and plain JavaScript. React hydrates prerendered markup; Vue/Preact may replace it (allowed re-render); Solid and some older Svelte/Lit builds need an explicit `framework`; plain JS reports `undetected` and should set `framework`/policies accordingly. React 19 native head tags are adopted; do not mix two metadata owners.

### Important limitations and safety

- Build-time data is a snapshot. Prerender only public or intentionally chosen authenticated content. Never put private, user-specific or secret data into static HTML; use `storageState` only for routes whose content may be published.
- Blood Browser is the default `auto` browser and is pre-alpha. JavaScript, layout and CDP support are incomplete, audio and video are unavailable and TLS is unaudited. It supports Linux x64 with AVX2 or arm64 (Armv8.2 with dot product) with glibc 2.28+ and macOS 15+ arm64 only; Windows, Intel Macs and Alpine/musl fall back to Chrome/Edge under `auto`. Set `browser: 'chrome'` when full Chromium behavior is required; explicit choices do not fall back.
- Hydration mismatches from time, randomness, viewport, storage or load-state-dependent markup should be fixed in the app or handled with `freezeTime`, `randomSeed`, `hydration.allowRerender`, `hydration.skip` or `routeOverrides`.
- `Head` is client-side only. `tags` script/style text is escaped; `noscript.html` is trusted raw HTML and must never receive untrusted input.
- Path locale prefixes require app routing or translated `routes`; a cookie/localStorage-only locale does not create crawlable URLs.
- Query strings are ignored for route identity. Unbounded crawling needs `maxRoutes` or explicit routes. Route output collisions fail the run. `cleanDestination` and `pruneStaleRoutes` are destructive to generated output; review target directories before enabling.
- CSP `hash` cannot cover inline event handlers or `style=""`; CSP `strict` does not rewrite app-supplied inline `Head` tags. `inlineCss: 'critical'` adds an inline `onload` swap handler that a strict `script-src` blocks.
- Screenshots reflect the configured viewport, not a device matrix. `saveAs` skips hydration verification and drift.
- Keep baseline and incremental cache files outside source/output trees. `pruneStaleRoutes` only touches files listed in the previous manifest.

## Working on this repository

For contributors and agents editing `snappy-prerender` itself:

```sh
npm install
npm test                 # unit tests
npm run test:integration # browser/integration tests
npm run lint             # Biome check
npm run benchmark -- --routes 300 --concurrency 8 --browser blood
npm run benchmark -- --routes 300 --concurrency 8 --browser chrome
node demo/build.mjs      # rebuild demo/site (slow: full testcase prerender)
```

- Blood Browser is the default `auto` backend; use `--browser chrome` for a full-Chromium benchmark or verification run. Benchmark results are workload-specific; keep the same host, route count and concurrency when comparing.

- Source is plain JavaScript with JSDoc; write no TypeScript files or `.ts`/`.tsx`.
- Keep public options, CLI flags and `docs/` in sync when adding a capability. Add tests for the behavior and document defaults/limits.
- Package files shipped to npm are declared in `package.json` `files` (currently `src`, `assets`, `docs`, `CHANGELOG.md`, `LICENSE`, `README.md`, `AGENTS.md`).
- Do not commit or publish to npm unless the user explicitly asks. Never record secrets, tokens, cookies or private URLs in repository files.
- The demo uses relative package files; preserve unrelated untracked archives and user changes.
