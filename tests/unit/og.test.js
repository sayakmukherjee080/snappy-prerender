import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { serialize } from 'parse5';
import { resolveConfig } from '../../src/core/config.js';
import {
  renderCardTemplate,
  routeToOgImageFile,
  shouldGenerateOgImage,
} from '../../src/core/og-images.js';
import {
  applyOgTags,
  documentHasMetaKey,
  prepareOgMetadata,
  removeGeneratedOgTags,
  resolveOpenGraphImageUrl,
  resolveOpenGraphPageUrl,
  shouldApplyOgTags,
} from '../../src/core/og-tags.js';

function el(tag, attrs = {}, children = []) {
  return {
    nodeName: tag,
    tagName: tag,
    attrs: Object.entries(attrs).map(([name, value]) => ({ name, value })),
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    childNodes: children,
    parentNode: null,
  };
}

function text(value) {
  return { nodeName: '#text', value };
}

function doc({ title = 'Home', description = 'Welcome', headExtra = [], canonical = null } = {}) {
  const head = [
    el('meta', { charset: 'utf-8' }),
    el('title', {}, [text(title)]),
    el('meta', { name: 'description', content: description }),
    ...headExtra,
  ];
  if (canonical) head.push(el('link', { rel: 'canonical', href: canonical }));
  return {
    nodeName: '#document',
    childNodes: [
      {
        nodeName: 'html',
        tagName: 'html',
        attrs: [],
        namespaceURI: 'http://www.w3.org/1999/xhtml',
        childNodes: [
          {
            nodeName: 'head',
            tagName: 'head',
            attrs: [],
            namespaceURI: 'http://www.w3.org/1999/xhtml',
            childNodes: head,
            parentNode: null,
          },
          el('body', {}, [el('h1', {}, [text(title)])]),
        ],
        parentNode: null,
      },
    ],
  };
}

const config = (overrides = {}) =>
  resolveConfig({
    metadata: { siteUrl: 'https://example.com', siteName: 'Example' },
    ogTags: true,
    ...overrides,
  });

const meta = (route, overrides = {}) => ({
  title: `Title ${route}`,
  description: `Description ${route}`,
  canonical: null,
  lang: 'en',
  ...overrides,
});

describe('Open Graph metadata injection', () => {
  it('resolves surface URLs from canonical or route policy', () => {
    assert.equal(
      resolveOpenGraphPageUrl({
        route: '/docs',
        meta: meta('/docs'),
        config: config({
          base: '/app/',
          metadata: { siteUrl: 'https://example.com', trailingSlash: 'always' },
        }),
      }),
      'https://example.com/app/docs/',
    );
    assert.equal(
      resolveOpenGraphPageUrl({
        route: '/docs',
        meta: meta('/docs', { canonical: '/custom' }),
        config: config(),
      }),
      'https://example.com/custom',
    );
    assert.equal(
      resolveOpenGraphPageUrl({
        route: '/docs',
        meta: meta('/docs', { canonical: 'https://other.example/page' }),
        config: config(),
      }),
      'https://other.example/page',
    );
    assert.equal(
      resolveOpenGraphPageUrl({
        route: '/docs',
        meta: meta('/docs', { canonical: '//cdn.example/page' }),
        config: config(),
      }),
      'https://cdn.example/page',
    );
    assert.equal(
      resolveOpenGraphImageUrl('/share.png', config({ base: '/app/' })),
      'https://example.com/app/share.png',
    );
  });

  it('fills missing tags from page metadata without duplicating existing tags', async () => {
    const document = doc({
      title: 'Docs',
      description: 'Guides',
      headExtra: [el('meta', { property: 'og:title', content: 'Existing OG title' })],
      canonical: 'https://example.com/docs/',
    });
    const cfg = config();
    const pageMeta = {
      title: 'Docs',
      description: 'Guides',
      canonical: 'https://example.com/docs/',
    };
    const prepared = await prepareOgMetadata({ route: '/docs', meta: pageMeta, config: cfg });
    const changed = await applyOgTags({
      document,
      route: '/docs',
      config: cfg,
      meta: pageMeta,
      prepared,
    });
    assert.equal(changed, true);
    const html = serialize(document);
    assert.equal(html.match(/property="og:title"/g).length, 1);
    assert.match(html, /property="og:title" content="Existing OG title"/);
    assert.match(html, /property="og:description" content="Guides"/);
    assert.match(html, /property="og:type" content="website"/);
    assert.match(html, /property="og:url" content="https:\/\/example\.com\/docs\/"/);
    assert.match(html, /property="og:site_name" content="Example"/);
    assert.match(html, /name="twitter:title" content="Docs"/);
    assert.match(html, /name="twitter:description" content="Guides"/);
    assert.match(html, /name="twitter:card" content="summary"/);
    assert.equal(documentHasMetaKey(document, 'og:image'), false);
  });

  it('adds generated image dimensions, alt and twitter tags', async () => {
    const document = doc({ title: 'Docs', description: 'Guides' });
    const cfg = config();
    const pageMeta = meta('/docs', { title: 'Docs', description: 'Guides' });
    const prepared = await prepareOgMetadata({ route: '/docs', meta: pageMeta, config: cfg });
    await applyOgTags({
      document,
      route: '/docs',
      config: cfg,
      meta: pageMeta,
      prepared,
      generatedImage: {
        url: 'https://example.com/og/docs.png',
        width: 1200,
        height: 630,
        alt: 'Docs',
      },
    });
    const html = serialize(document);
    assert.match(html, /property="og:image" content="https:\/\/example\.com\/og\/docs\.png"/);
    assert.match(html, /property="og:image:width" content="1200"/);
    assert.match(html, /property="og:image:height" content="630"/);
    assert.match(html, /property="og:image:alt" content="Docs"/);
    assert.match(html, /name="twitter:image" content="https:\/\/example\.com\/og\/docs\.png"/);
    assert.match(html, /name="twitter:image:alt" content="Docs"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
  });

  it('keeps explicit tags and reuses their image for missing twitter metadata', async () => {
    const document = doc({
      headExtra: [el('meta', { property: 'og:image', content: 'https://cdn.example/manual.png' })],
    });
    const cfg = config();
    const pageMeta = meta('/manual', {
      canonical: 'https://example.com/manual/',
    });
    const prepared = await prepareOgMetadata({ route: '/manual', meta: pageMeta, config: cfg });
    await applyOgTags({ document, route: '/manual', config: cfg, meta: pageMeta, prepared });
    const html = serialize(document);
    assert.equal(html.match(/property="og:image"/g).length, 1);
    assert.match(html, /property="og:image" content="https:\/\/cdn\.example\/manual\.png"/);
    assert.match(html, /name="twitter:image" content="https:\/\/cdn\.example\/manual\.png"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
  });

  it('removes and regenerates only its marked tags on a rerun', async () => {
    const document = doc();
    const cfg = config();
    const firstMeta = meta('/docs', { title: 'First' });
    const first = await prepareOgMetadata({ route: '/docs', meta: firstMeta, config: cfg });
    await applyOgTags({
      document,
      route: '/docs',
      config: cfg,
      meta: firstMeta,
      prepared: first,
    });
    assert.equal(removeGeneratedOgTags(document), true);
    assert.equal(documentHasMetaKey(document, 'og:title'), false);
    const secondMeta = meta('/docs', { title: 'Second', description: 'Changed' });
    const second = await prepareOgMetadata({ route: '/docs', meta: secondMeta, config: cfg });
    await applyOgTags({
      document,
      route: '/docs',
      config: cfg,
      meta: secondMeta,
      prepared: second,
    });
    const html = serialize(document);
    assert.equal(html.match(/property="og:title"/g).length, 1);
    assert.match(html, /property="og:title" content="Second"/);
    assert.equal(removeGeneratedOgTags(document), true);
    assert.equal(removeGeneratedOgTags(document), false);
  });

  it('filters routes with include and exclude patterns', () => {
    const options = { include: ['/docs/*'], exclude: ['/docs/private'] };
    assert.equal(shouldApplyOgTags('/docs/start', options), true);
    assert.equal(shouldApplyOgTags('/docs/private', options), false);
    assert.equal(shouldApplyOgTags('/about', options), false);
    assert.equal(shouldApplyOgTags('/about', { include: [], exclude: [] }), true);
  });

  it('uses async type and image callbacks and can disable twitter tags', async () => {
    const cfg = config({
      metadata: { siteUrl: 'https://example.com', defaultImage: '/fallback.png' },
      ogTags: {
        type: async ({ route }) => (route === '/article' ? 'article' : 'website'),
        image: async () => null,
        twitter: false,
      },
    });
    const pageMeta = meta('/article');
    const prepared = await prepareOgMetadata({ route: '/article', meta: pageMeta, config: cfg });
    assert.equal(prepared.type, 'article');
    const document = doc();
    await applyOgTags({ document, route: '/article', config: cfg, meta: pageMeta, prepared });
    const html = serialize(document);
    assert.match(html, /property="og:type" content="article"/);
    assert.equal(html.includes('og:image'), false);
    assert.equal(html.includes('twitter:'), false);
  });
});

describe('Open Graph card helpers', () => {
  it('maps routes to safe output files and applies include/exclude filters', () => {
    assert.equal(routeToOgImageFile('/', { directory: 'og', format: 'png' }), 'og/index.png');
    assert.equal(routeToOgImageFile('/docs/', { directory: 'og', format: 'png' }), 'og/docs.png');
    assert.equal(
      routeToOgImageFile('/blog/post', { directory: 'cards', format: 'jpeg' }),
      'cards/blog/post.jpg',
    );
    const options = { include: ['/blog/*'], exclude: ['/blog/private'] };
    assert.equal(shouldGenerateOgImage('/blog/post', options), true);
    assert.equal(shouldGenerateOgImage('/blog/private', options), false);
    assert.equal(shouldGenerateOgImage('/docs', options), false);
    assert.equal(shouldGenerateOgImage('/docs', { include: [], exclude: [] }), true);
  });

  it('escapes template tokens and leaves missing tokens empty', () => {
    const html = renderCardTemplate(
      '<h1>{{title}}</h1><p>{{ missing }}</p><i>{{description}}</i>',
      { title: 'A & B <spot>', description: '"quoted"' },
    );
    assert.equal(html, '<h1>A &amp; B &lt;spot&gt;</h1><p></p><i>&quot;quoted&quot;</i>');
  });

  it('normalises knobs, requires siteUrl and implies ogTags for ogImages', () => {
    const config = resolveConfig({
      metadata: { siteUrl: 'https://example.com' },
      ogImages: {
        width: 800,
        height: 420,
        format: 'jpeg',
        quality: 75,
        directory: 'cards',
        include: '/blog/*',
        style: { background: '#101010', logo: null },
      },
    });
    assert.equal(config.ogImages.enabled, true);
    assert.equal(config.ogTags.enabled, true);
    assert.equal(config.ogImages.width, 800);
    assert.deepEqual(config.ogImages.include, ['/blog/*']);
    assert.equal(config.ogImages.style.background, '#101010');
    assert.throws(() => resolveConfig({ ogTags: true }), /metadata\.siteUrl/);
    assert.throws(() => resolveConfig({ ogImages: true }), /metadata\.siteUrl/);
    assert.throws(
      () =>
        resolveConfig({
          metadata: { siteUrl: 'https://example.com' },
          ogTags: false,
          ogImages: true,
        }),
      /ogImages requires ogTags/,
    );
    assert.throws(
      () =>
        resolveConfig({
          metadata: { siteUrl: 'https://example.com' },
          ogImages: { width: 0 },
        }),
      /ogImages\.width/,
    );
    assert.throws(
      () =>
        resolveConfig({
          metadata: { siteUrl: 'https://example.com' },
          ogImages: { directory: '../escape' },
        }),
      /ogImages\.directory/,
    );
    assert.throws(
      () =>
        resolveConfig({
          metadata: { siteUrl: 'https://example.com' },
          ogImages: { style: { background: 'red;} body{display:none' } },
        }),
      /ogImages\.style\.background/,
    );
  });
});
