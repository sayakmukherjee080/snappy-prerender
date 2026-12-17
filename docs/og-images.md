# Open Graph tags and card images

`snappy-prerender` can fill missing Open Graph and Twitter tags from each route's final metadata and render a template-based card image per URL during the prerender. Both features run at build time in the same browser pool used for rendering; no runtime client code or new dependency is added.

`metadata.siteUrl` is required whenever `ogTags` or `ogImages` is enabled, because `og:url` and card image URLs must be absolute public URLs. Put sub-path deployments in `base`.

## Automatic tags

```js
snappy({
  metadata: {
    siteUrl: 'https://example.com',
    siteName: 'Example',
    trailingSlash: 'always',
  },
  ogTags: true,
});
```

For every route the injector reads the final document metadata and fills only missing tags:

- `<title>` becomes `og:title` and `twitter:title`.
- `meta[name="description"]` becomes `og:description` and `twitter:description`.
- The canonical URL, or the route URL computed from `base` and `trailingSlash`, becomes `og:url`.
- `metadata.siteName` becomes `og:site_name`.
- `og:type` defaults to `website`.
- `twitter:card` becomes `summary_large_image` when an image exists, otherwise `summary`.
- A configured fallback image becomes `og:image` and `twitter:image`.

Existing app tags always win. Generated tags carry `data-snappy-og="generated"`, so rerunning on already-prerendered HTML replaces the package's previous tags without touching app-owned ones.

### `ogTags` options

`ogTags` accepts `true`, `false` or an object:

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Enable automatic tag injection in the object form |
| `twitter` | `true` | Emit missing Twitter tags. Set `false` to skip them |
| `type` | `website` | A string or sync/async callback `({ route, meta, url, config }) => string` |
| `image` | `null` | A string, path/URL or sync/async callback `({ route, meta, url, type, config }) => string \| null` |
| `include` | `[]` | Route patterns that opt tags in. Empty means every route |
| `exclude` | `[]` | Route patterns that opt tags out |

When `ogTags.image` is not configured, `metadata.defaultImage` is used as the fallback. When a callback returns `null`, no image is added and `defaultImage` is not substituted for that route. Without any image, the image tags are omitted rather than pointing at a broken URL.

## Card image rendering

```js
snappy({
  metadata: {
    siteUrl: 'https://example.com',
    siteName: 'Example',
  },
  ogTags: true,
  ogImages: {
    width: 1200,
    height: 630,
    format: 'png',
    directory: 'og',
    include: ['/blog/*'],
    exclude: ['/blog/draft'],
    style: {
      background: '#111827',
      foreground: '#f9fafb',
      muted: '#9ca3af',
      accent: '#7bd88f',
      fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      logo: './assets/logo.png',
    },
  },
});
```

Enabling `ogImages` turns `ogTags` on unless you configured it yourself. Each selected route with no explicit `og:image` gets a card rendered from its final title, description, URL, type, locale and site name. The card is written under the output directory and wired into:

- `og:image`, `og:image:width`, `og:image:height`, `og:image:alt`
- `twitter:image`, `twitter:image:alt`, `twitter:card=summary_large_image`

Routes that already contain an `og:image` tag keep it and no card file is rendered for them. If an existing `og:image` is present but `twitter:image` is missing, the injector reuses the explicit image URL for `twitter:image`. Generated cards take precedence over `ogTags.image` and `metadata.defaultImage` for routes where they are rendered.

Files map directly from the route: `/` becomes `<directory>/index.png`, `/docs` becomes `<directory>/docs.png`, and `/blog/post` becomes `<directory>/blog/post.png`. With `format: "jpeg"` the extension is `.jpg`. Card URLs use the page origin plus `base`, so sub-path and locale-domain deployments point at the correct host.

### `ogImages` options

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Enable card rendering in the object form |
| `template` | `null` | Path to a custom HTML template. Omit to use the built-in card layout |
| `width` | `1200` | Viewport and image width in pixels. Positive integer |
| `height` | `630` | Viewport and image height in pixels. Positive integer |
| `format` | `png` | `png` or `jpeg` |
| `quality` | `90` | JPEG quality, integer from 0 to 100 |
| `directory` | `og` | Relative output directory for cards. Must stay inside the output directory |
| `include` | `[]` | Route patterns that opt cards in. Empty means every route |
| `exclude` | `[]` | Route patterns that opt cards out |
| `data` | `null` | Sync/async callback returning extra or overridden template fields |
| `style` | built-in dark palette | `background`, `foreground`, `muted`, `accent`, `fontFamily`, `logo` |

The built-in card layout shows the logo and site name at the top, the page title and clamped description in the middle, and the URL plus an accent bar at the bottom. Dimensions scale the layout down for smaller cards.

`style.logo` accepts a local image file (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.avif`), an absolute `http(s)` URL or a `data:image/...` URL. Local logos are read once per run and inlined into the card as data URLs. Remote logos are fetched by the card browser during rendering and must be reachable when the prerender runs. Relative `template` and logo paths resolve from the config file directory when using the CLI, or from the working directory for programmatic calls.

### Custom templates

Set `template` to an HTML file. The renderer loads it in a fresh browser context with the configured viewport, waits for load and fonts, then captures a viewport screenshot. Templates can use inline CSS, inline SVG, data URLs and embedded scripts; relative local asset paths need to be rewritten to data URLs or absolute URLs because the document is rendered from an isolated context.

`{{token}}` placeholders are replaced with HTML-escaped values:

- Route values: `title`, `description`, `siteName`, `url`, `route`, `type`, `locale`
- Style values: `logo`, `background`, `foreground`, `muted`, `accent`, `fontFamily`
- Render dimensions: `width`, `height`
- Custom fields returned by `data`

Unknown or empty tokens become an empty string. There is no raw HTML token; build static markup in the template itself and use tokens for metadata values.

`data` receives `{ route, meta, url, type, title, description, siteName, config }` and may return an object of string, number, boolean or null values. Its fields merge after the defaults, so a callback can override `title`, `description`, `siteName` or style tokens, and can add fields used by a custom template.

## Output, dry runs and incremental builds

Cards are rendered during the normal write phase using the existing browser pool. The run report records each generated card in `routeDetails[].ogImage` (`file`, `url`, `width`, `height`, `format`, `alt`) and lists the written image in `report.files`.

- `dryRun: true` renders and reports planned cards with status `dry-run` without writing files.
- `saveAs` set to `png` or `jpeg` skips HTML metadata and card rendering.
- Incremental caches store generated card files beside cached HTML and restore them when a later build wipes or replaces the output directory.
- Changing `ogTags`, `ogImages`, the card template file or a local logo changes the incremental scope and forces fresh output.
- `stripBuildOriginMetadata` and `failOnBuildOriginMetadata` still inspect the final output; generated card URLs use `metadata.siteUrl`, never the temporary build server.

To force a route to be re-rendered every run while using cards, use `incremental.exclude` or `routeOverrides`.

## CLI flags

```bash
snappy-prerender --og-tags --og-images
snappy-prerender --og-images --og-image-template ./og/card.html --og-image-width 1200 --og-image-height 630 --og-image-format png --og-image-quality 90 --og-image-dir og
```

Advanced callbacks, style knobs, filters and fallback image rules belong in `snappy.config.js`.

## Precedence summary

1. App-owned tags already in the final document.
2. Generated card image for the route, when `ogImages` is enabled and no `og:image` exists.
3. `ogTags.image` callback/string.
4. `metadata.defaultImage`.
5. No image: omit image tags and use `twitter:card=summary`.

`Head` and `setHead` remain the runtime metadata API for app-driven updates after hydration. Automatic tags are a build-time fallback for routes that never mount `Head` or leave individual tags unset.
