<p align="center">
  <img src="https://raw.githubusercontent.com/sayakmukherjee080/snappy-prerender/main/assets/snappy-logo.png" width="150" alt="snappy-prerender logo">
</p>

# snappy-prerender

**Static prerendering for existing single-page apps. MIT-licensed react-snap alternative.**

snappy-prerender turns a client-rendered build into one static HTML file per route. It runs after your normal build, opens each route in a browser, and writes the rendered page. The first response then contains the page content and metadata instead of an empty `<div id="root">`. The app still boots and hydrates as usual. It works with React, Vue, Svelte, Preact, Angular, Solid, Lit, Ember and plain JavaScript through a Vite plugin or CLI. No server renderer or framework migration is needed.

[![npm](https://img.shields.io/npm/v/snappy-prerender.svg)](https://www.npmjs.com/package/snappy-prerender)
[![npm downloads](https://img.shields.io/npm/dm/snappy-prerender.svg)](https://www.npmjs.com/package/snappy-prerender)
[![node](https://img.shields.io/node/v/snappy-prerender.svg)](https://www.npmjs.com/package/snappy-prerender)
[![license](https://img.shields.io/npm/l/snappy-prerender.svg)](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/LICENSE)

<a href="https://www.producthunt.com/products/snappy-prerender?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-snappy-prerender" target="_blank" rel="noopener noreferrer"><img alt="snappy-prerender - Turn your existing SPA into static HTML | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1297695&amp;theme=neutral&amp;t=1793431121819"></a>

**See it working:** the [before/after demo](https://github.com/sayakmukherjee080/snappy-prerender/tree/main/demo) builds the same app twice and shows what a crawler receives from each.

## Quick start

### Instruct your agent

Paste this into your coding agent (Claude Code, Codex, Cursor, OpenCode, or any agent that can run commands and edit files):

> Set up `snappy-prerender` for this project. If it is not installed, run `npm install --save-dev snappy-prerender`. Read `node_modules/snappy-prerender/AGENTS.md` (or the [agent guide on GitHub](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/AGENTS.md)) and follow its setup checklist: inspect the framework, build output and browser target, wire the Vite plugin or postbuild CLI, configure routes, metadata, browser selection and any needed prerender options, enable per-route Open Graph tags and card images when useful, then verify with a dry run and a real build.

The agent guide lists every capability, option, CLI flag, framework note and limitation, plus setup and troubleshooting checks. The package ships `AGENTS.md`, so an agent working in an installed project can read it directly from `node_modules/snappy-prerender/AGENTS.md`.

Manual setup:

```sh
npm install --save-dev snappy-prerender
```

**Vite.** Add the plugin after your framework plugin. `vite build` then prerenders the output.

```js
// vite.config.js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import snappy from 'snappy-prerender';

export default defineConfig({
  plugins: [react(), snappy()],
});
```

**Any static build.** Point the CLI at the output directory.

```sh
npx snappy-prerender dist
```

**Create React App.** Run it after every build:

```json
{
  "scripts": {
    "build": "react-scripts build",
    "postbuild": "snappy-prerender build"
  }
}
```

**Guided setup.** `npx snappy-prerender init` detects Vite or Create React App, asks for routes, site URL and title template, and writes a `snappy.config.js` containing only the options you set.

A failed render fails the build. Hydration, audit and page errors are reported by default; enable their failure gates when you want them enforced.

By default, `browser: 'auto'` tries Blood Browser first, then installed Chrome or Edge, Playwright-managed Chromium, a cached Chrome for Testing build and a one-time download. See [Browser support](#browser-support).

## Coming from react-snap

Run `npx snappy-prerender init`. It reads the `reactSnap` block in `package.json`, maps the options, and reports ignored keys with a reason. Most options keep their names. A few are renamed for current browsers, such as `puppeteerArgs` to `browserArgs` and `http2PushManifest` to `preloadManifest`. The full mapping is in the [migration guide](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/react-snap-migration.md).

| | react-snap | snappy-prerender |
| --- | --- | --- |
| Last release | 1.23.0, December 2018 | Active |
| Browser | Puppeteer-era Chromium | Blood Browser by default, with Chrome, Edge or Playwright Chromium fallback |
| Frameworks | React | React, Vue, Svelte, Preact, Angular, Solid, Lit, Ember, plain JavaScript |
| React 18 and 19 | Open compatibility issue since 2023 | Supported |
| Boot check | No | Per route |
| Head and meta tags | External library or app code | Built in |
| Sitemap and `llms.txt` | No | Yes |
| License | MIT | MIT |

No react-snap code is reused.

## What you get

- **Static HTML per route.** `route/index.html` or `route.html`, plus `404.html`. Routes come from a list, links, a sitemap or a crawl.
- **Metadata and card images in the first response.** Titles, descriptions, canonical URLs, Open Graph, Twitter cards and JSON-LD, with optional automatic per-route tags and template-rendered Open Graph card images. React apps get `Head`; other frameworks call `setHead`. Site defaults live in one `metadata` block.
- **Discovery files.** A sitemap built from rendered routes, a sitemap line in `robots.txt`, and an optional `llms.txt` index for AI crawlers.
- **Boot check.** Reloads each page with your bundle and reports hydrated, re-rendered or undetected, with per-route policies.
- **Browser selection.** `auto` tries Blood Browser first, then Chrome, Edge, Playwright Chromium, a cached Chrome for Testing build or a download. See [Browser support](#browser-support).
- **Deterministic output.** Frozen clock, time zone and seeded `Math.random` during the build.
- **Captured state.** Ajax responses, `window.snapSaveState()` data, CSS-in-JS styles and form values are written into the page.
- **Output tuning.** Critical CSS, HTML and CSS minification, preconnect and preload hints, a preload manifest, and strict or hash-based CSP.
- **Third-party assets.** Download and localize allowlisted CSS, fonts, images and scripts into the build with `vendorAssets`.
- **Locales.** Path-prefixed or single-locale builds with `hreflang`, localized URLs, sitemap alternates and cookie/localStorage SEO locale seeding.
- **Incremental builds.** Reuses unchanged routes and revalidates cached API responses, generated cards and vendored assets.
- **Audit and drift.** Reports broken links, metadata, sitemap and CSP issues, plus changes against a saved baseline.

## Automatic Open Graph tags and card images

Every route can get its own Open Graph and Twitter tags, plus a generated card image, without adding `Head` to every page:

```js
// snappy.config.js
export default {
  metadata: {
    siteUrl: 'https://example.com',
    siteName: 'Example',
    trailingSlash: 'always',
  },
  ogTags: {
    type: ({ route }) => (route.startsWith('/blog/') ? 'article' : 'website'),
  },
  ogImages: {
    width: 1200,
    height: 630,
    format: 'png', // or 'jpeg'
    quality: 90,
    directory: 'og',
    include: ['/blog/*'],
    style: {
      background: '#111827',
      foreground: '#f9fafb',
      muted: '#9ca3af',
      accent: '#34d399',
      fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      logo: './assets/logo.png',
    },
  },
};
```

- `ogTags: true` fills missing `og:title`, `og:description`, `og:type`, `og:url`, `og:site_name` and Twitter tags from each route's final title, description, canonical URL and metadata defaults. Existing app tags always win. Async `type` and `image` callbacks, route `include`/`exclude`, `twitter: false`, and `metadata.defaultImage` fallback are supported. If no image exists, image tags are omitted and `twitter:card` is `summary`.
- `ogImages` renders one card per route using the existing browser pool. It writes `og/...` images, injects `og:image`, `og:image:width`, `og:image:height`, `og:image:alt`, `twitter:image`, `twitter:image:alt` and `twitter:card=summary_large_image`, and skips routes that already provide `og:image`. Enabling `ogImages` enables `ogTags` unless you configure it yourself.
- Knobs: `width`, `height`, `format`, `quality`, `directory`, `include`, `exclude`, `data` callback, `style` colors/font/logo, and `template` for a custom HTML file with escaped `{{title}}`, `{{description}}`, `{{url}}`, `{{route}}`, `{{siteName}}`, `{{logo}}` and custom tokens.
- CLI flags: `--og-tags`, `--og-images`, `--og-image-template`, `--og-image-width`, `--og-image-height`, `--og-image-format`, `--og-image-quality` and `--og-image-dir`.
- Generated cards are stored and restored by `incremental`, appear in `report.routeDetails[].ogImage` and `report.files`, and respect `dryRun`. Both features require `metadata.siteUrl`. See [Open Graph tags and card images](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/og-images.md) for every option, token and precedence rule.

## Browser support

- `browser: 'auto'` (default) tries Blood Browser first, then the system Chrome channel, the system Edge channel, Playwright-managed Chromium, a cached Chrome for Testing build and finally a one-time Chrome for Testing download.
- Explicit choices never fall back: `blood` uses Blood Browser only, `chrome` and `msedge` only use that channel, `chromium` only uses Playwright-managed Chromium, and an executable path is launched directly. Set `browser: 'chrome'` to opt out of Blood Browser; install Chrome yourself or leave `auto` enabled to reach the fallback chain.
- Blood Browser launches over CDP with pinned `@context-dot-dev/blood-browser` 0.1.1 and `playwright-core` 1.66.1. It listens on an ephemeral loopback port with a random bearer token passed only in the child process environment (never in CLI arguments or logs) and `--allow-private-networks` so it can load the local prerender server. The child process is stopped on startup failure and closed with the browser. TLS validation stays on unless `ignoreHTTPSErrors: true` is set.
- Blood Browser officially supports Linux x64 with AVX2 or arm64 (Armv8.2 with dot product) with glibc 2.28+ (Ubuntu 20.04, Debian 10, RHEL 8, Amazon Linux 2023 or newer) and macOS 15+ on Apple silicon. Windows, Intel Macs and Alpine/musl have no native program and fall back to Chrome or Edge under `auto`.
- Blood Browser is pre-alpha: JavaScript, layout and CDP support are incomplete, audio and video are not available, and its TLS implementation is unaudited. Use `browser: 'chrome'` when the app needs full Chromium behavior or production reliability.
- `browserArgs`, `headless: false` and `browserDownload*` apply only to Chrome launch paths; `browserArgs` logs a warning and has no effect with explicit `browser: 'blood'`. Node.js 22.12 or later remains required; Blood Browser's launcher runs under the current Node, replacing itself with the native program on Node 22.15+ or 23.11+ and forwarding signals on older Node versions.

### Benchmark

On an Ubuntu 24.04 arm64 host with 2× ARM Neoverse-N1 and Node 24.21.0, 300 plain static routes at concurrency 8 took **305.7s with Chrome 156** versus **38.1s with Blood Browser 0.1.1** (8.0× faster). With hydration verification on 30 routes, Chrome took **62.4s** versus **8.5s** for Blood (7.3× faster). Results are specific to simple static pages; JS-heavy pages can differ. Reproduce with `npm run benchmark -- --routes 300 --concurrency 8 --browser chrome` and `--browser blood`.

## How it works

1. Serves the built output on a loopback port.
2. Opens each route in a fresh browser context and follows same-origin links when crawling.
3. Waits for `window.__prerenderReady`, a selector or network idle.
4. Saves the rendered DOM and cleans it up, optionally inlining CSS and minifying.
5. Writes each route's HTML file, plus discovery files when enabled.
6. Reloads each page with your bundle and reports how the app booted.

The renderer uses the `SnappyPrerender` user agent, so apps can skip analytics or change API hosts during the build.

## What crawlers and AI assistants see

Search and AI crawlers read the first HTML response. GPTBot, ClaudeBot and PerplexityBot do not guarantee JavaScript execution. Googlebot can render JavaScript, but only in a later pass. A client-rendered app returns an empty root to all of them.

After prerendering, each route's HTML includes the page text, title, description, canonical URL, Open Graph tags and any JSON-LD. Browsers still load the full app afterwards.

## Framework support

The test matrix builds the same multi-route site in every framework and prerenders it. It runs both the oldest and newest versions below.

| Framework | Oldest validated | Newest validated |
| --- | --- | --- |
| React | 16.8.0 | 19.2.0 |
| Vue | 3.0.0 | 3.5.44 |
| Svelte | 3.29.0 | 5.57.3 |
| Preact | 10.5.4 | 11.1.1 |
| Angular | 10.1.6 | 22.2.4 |
| Solid | 0.20.3 | 1.9.18 |
| Lit | lit-html 1.3.0 | 3.3.3 |
| Ember | 3.22.0 | 7.3.0 |
| Plain JavaScript | any | any |

React hydrates the prerendered markup, so boot checks report real mismatches. Vue and Preact client-only builds replace it on boot; those show as allowed re-renders. Solid needs `framework: 'solid'`; some older Svelte and Lit builds need the option too. Per-version results are in the [test matrix](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/testcase/README.md#validation-status).

CI also covers React 16.8 through 19.2 and Vite 6, 7 and 8.

## When not to use it

- Your app already renders HTML on the server: Next.js, Remix, Astro, Nuxt, SvelteKit or Angular Universal.
- The page depends on live per-request data or the logged-in user. Prerendered HTML is a build-time snapshot; leave those routes client-rendered or exclude them.
- You need different HTML per visitor. Use a server renderer for that.

## FAQ

### Is react-snap still maintained?

No. Its last npm release was 1.23.0 in December 2018, its last source commit was in October 2019, and its React 18 compatibility issue has been open since April 2023.

### Can I get SEO for a React app without Next.js or server-side rendering?

Yes. Prerendering gives search and AI crawlers full HTML for every route while the app stays a client-rendered SPA. It fits marketing pages, docs, blogs and CMS-backed content, but not pages that must differ per request.

### Do I need to change my app code?

Usually not. If data loads after the first render, set `window.__prerenderReady = true` or pass a `waitFor` selector. Time and random values are frozen during the build.

### What if a page fetches data from an API?

The data is fetched during the build and written into the HTML. With `cacheAjaxRequests`, responses are also written into the page so the client starts from the same data.

### Does it need Chrome?

Not on platforms Blood Browser supports: `browser: 'auto'` (the default) tries Blood Browser first, then installed Chrome or Edge, Playwright-managed Chromium, a cached Chrome for Testing build and finally a one-time Chrome for Testing download. On Windows, Intel Macs and Alpine/musl, `auto` uses that fallback chain. Setting `browser: 'chrome'` skips Blood Browser but requires installed Chrome because explicit choices never fall back. You can pin or disable the Chrome for Testing download. See [Browser support](#browser-support) for Blood Browser's platform requirements and pre-alpha limitations.

### How is this different from a prerendering service?

A prerendering service renders pages per request for bots on its own servers. snappy-prerender renders at build time and writes plain files that any static host serves. It needs no proxy, bot detection or vendor.

## Documentation

- [Agent guide and complete capability reference](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/AGENTS.md)
- [Configuration, options and API](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/configuration.md)
- [Head and metadata](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/head.md)
- [Open Graph tags and card images](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/og-images.md)
- [Rendering, readiness and hydration](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/hydration.md)
- [Output, assets and captured state](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/output.md)
- [Locales and hreflang](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/locales.md)
- [Audit, reports and content drift](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/audit.md)
- [Report schema and audit rules](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/report.md)
- [Migrating from react-snap](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/react-snap-migration.md)
- [Limitations](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/docs/limitations.md)
- [Changelog](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/CHANGELOG.md)

## Requirements

- Node.js 22.12 or later
- Blood Browser on Linux x64 with AVX2 or arm64 (Armv8.2 with dot product) with glibc 2.28+, or macOS 15+ on Apple silicon; other platforms need Chrome or Edge installed or permission for a one-time Chrome for Testing download
- `beasties`, only if you use `inlineCss: 'critical'`

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/CONTRIBUTING.md). Report security issues as described in [SECURITY.md](https://github.com/sayakmukherjee080/snappy-prerender/blob/main/SECURITY.md).

```sh
npm install
npm test
npm run test:integration
npm run lint
```

## License

MIT
