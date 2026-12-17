import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { prerender } from '../../src/core/index.js';
import { cleanup, makeStaticSite, page, solidPng } from './support.js';

const extraDirs = [];
after(async () => {
  for (const dir of extraDirs) await fs.rm(dir, { recursive: true, force: true });
  await cleanup();
});

async function outputDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snappy-og-out-'));
  extraDirs.push(dir);
  return dir;
}

async function cachePath() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snappy-og-cache-'));
  extraDirs.push(dir);
  return path.join(dir, 'cache.json');
}

function ogOptions(sourceDir, overrides = {}) {
  return {
    sourceDir,
    crawl: false,
    verify: false,
    audit: false,
    logLevel: 'silent',
    captureFormState: false,
    captureRuntimeStyles: false,
    metadata: {
      siteUrl: 'https://example.com',
      siteName: 'Demo',
      trailingSlash: 'always',
    },
    ...overrides,
  };
}

function metaContent(html, attribute, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const tag = tags.find((candidate) => new RegExp(`${attribute}="${escaped}"`).test(candidate));
  return tag?.match(/content="([^"]*)"/i)?.[1] ?? null;
}

function pngDimensions(buffer) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function jpegDimensions(buffer) {
  assert.equal(buffer[0], 0xff);
  assert.equal(buffer[1], 0xd8);
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) throw new Error('invalid JPEG marker');
    const marker = buffer[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9) continue;
    const length = buffer.readUInt16BE(offset);
    if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker)) {
      return { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  throw new Error('JPEG dimensions marker not found');
}

describe('prerender integration: Open Graph tags and card images', () => {
  it('fills missing tags per route, respects existing tags and does not duplicate on reruns', async () => {
    const sourceDir = await makeStaticSite({
      'index.html': page('Home & more', [], '<meta name="description" content="Home description">'),
      'manual/index.html': page(
        'Manual',
        [],
        '<meta name="description" content="Manual description"><meta property="og:title" content="Manual custom title"><meta property="og:description" content="Manual custom description">',
      ),
    });
    const options = ogOptions(sourceDir, { include: ['/', '/manual'], ogTags: true });
    const first = await prerender(options);
    assert.equal(first.ok, true);

    const home = await fs.readFile(path.join(sourceDir, 'index.html'), 'utf8');
    assert.equal(metaContent(home, 'property', 'og:title'), 'Home &amp; more');
    assert.equal(metaContent(home, 'property', 'og:description'), 'Home description');
    assert.equal(metaContent(home, 'property', 'og:type'), 'website');
    assert.equal(metaContent(home, 'property', 'og:url'), 'https://example.com/');
    assert.equal(metaContent(home, 'property', 'og:site_name'), 'Demo');
    assert.equal(metaContent(home, 'name', 'twitter:title'), 'Home &amp; more');
    assert.equal(metaContent(home, 'name', 'twitter:card'), 'summary');
    assert.equal(metaContent(home, 'property', 'og:image'), null);
    assert.match(home, /data-snappy-og="generated"/);

    const manual = await fs.readFile(path.join(sourceDir, 'manual', 'index.html'), 'utf8');
    assert.equal(metaContent(manual, 'property', 'og:title'), 'Manual custom title');
    assert.equal(metaContent(manual, 'property', 'og:description'), 'Manual custom description');
    assert.equal(metaContent(manual, 'property', 'og:url'), 'https://example.com/manual/');

    const second = await prerender(options);
    assert.equal(second.ok, true);
    const rerun = await fs.readFile(path.join(sourceDir, 'index.html'), 'utf8');
    assert.equal((rerun.match(/property="og:title"/g) ?? []).length, 1);
    assert.equal((rerun.match(/name="twitter:title"/g) ?? []).length, 1);
    assert.equal((rerun.match(/property="og:url"/g) ?? []).length, 1);
  });

  it('uses the default image and async type and image callbacks as fallbacks', async () => {
    const sourceDir = await makeStaticSite({
      'index.html': page('Home', [], '<meta name="description" content="Home">'),
      'docs/index.html': page('Docs', [], '<meta name="description" content="Docs">'),
    });
    const fallback = await prerender(
      ogOptions(sourceDir, {
        include: ['/'],
        ogTags: true,
        metadata: {
          siteUrl: 'https://example.com',
          siteName: 'Demo',
          trailingSlash: 'always',
          defaultImage: '/share.png',
        },
      }),
    );
    assert.equal(fallback.ok, true);
    const home = await fs.readFile(path.join(sourceDir, 'index.html'), 'utf8');
    assert.equal(metaContent(home, 'property', 'og:image'), 'https://example.com/share.png');
    assert.equal(metaContent(home, 'name', 'twitter:image'), 'https://example.com/share.png');
    assert.equal(metaContent(home, 'name', 'twitter:card'), 'summary_large_image');

    const callbacks = await prerender(
      ogOptions(sourceDir, {
        include: ['/', '/docs'],
        ogTags: {
          type: async ({ route }) => (route === '/docs' ? 'article' : 'website'),
          image: async ({ route }) => (route === '/docs' ? '/callbacks/docs.png' : null),
        },
      }),
    );
    assert.equal(callbacks.ok, true);
    const docs = await fs.readFile(path.join(sourceDir, 'docs', 'index.html'), 'utf8');
    assert.equal(metaContent(docs, 'property', 'og:type'), 'article');
    assert.equal(
      metaContent(docs, 'property', 'og:image'),
      'https://example.com/callbacks/docs.png',
    );
    const homeAfter = await fs.readFile(path.join(sourceDir, 'index.html'), 'utf8');
    assert.equal(metaContent(homeAfter, 'property', 'og:image'), null);
    assert.equal(metaContent(homeAfter, 'name', 'twitter:card'), 'summary');
  });

  it('renders one card per route and leaves routes with an explicit og:image untouched', async () => {
    const sourceDir = await makeStaticSite({
      'index.html': page('Home', [], '<meta name="description" content="Home description">'),
      'docs/index.html': page('Docs', [], '<meta name="description" content="Docs description">'),
      'manual/index.html': page(
        'Manual',
        [],
        '<meta name="description" content="Manual description"><meta property="og:image" content="https://cdn.example/manual.png">',
      ),
    });
    const logoDir = await outputDir();
    const logo = path.join(logoDir, 'logo.png');
    await fs.writeFile(logo, solidPng(64, 64, [126, 231, 135]));
    const destination = await outputDir();
    const report = await prerender(
      ogOptions(sourceDir, {
        destination,
        base: '/app/',
        include: ['/', '/docs', '/manual'],
        ogImages: {
          style: {
            background: '#101010',
            foreground: '#ffffff',
            muted: '#bbbbbb',
            accent: '#00ff00',
            fontFamily: 'sans-serif',
            logo,
          },
        },
      }),
    );
    assert.equal(report.ok, true);
    assert.equal(
      report.routeDetails.find((route) => route.route === '/').ogImage.file,
      'og/index.png',
    );
    assert.equal(
      report.routeDetails.find((route) => route.route === '/docs').ogImage.file,
      'og/docs.png',
    );
    assert.equal(report.routeDetails.find((route) => route.route === '/manual').ogImage, null);

    const homeCard = await fs.readFile(path.join(destination, 'og', 'index.png'));
    const docsCard = await fs.readFile(path.join(destination, 'og', 'docs.png'));
    assert.deepEqual(pngDimensions(homeCard), { width: 1200, height: 630 });
    assert.deepEqual(pngDimensions(docsCard), { width: 1200, height: 630 });
    assert.notDeepEqual(homeCard, docsCard);
    assert.equal(
      await fs.stat(path.join(destination, 'og', 'manual.png')).then(
        () => true,
        () => false,
      ),
      false,
    );

    const home = await fs.readFile(path.join(destination, 'index.html'), 'utf8');
    assert.equal(metaContent(home, 'property', 'og:image'), 'https://example.com/app/og/index.png');
    assert.equal(metaContent(home, 'property', 'og:image:width'), '1200');
    assert.equal(metaContent(home, 'property', 'og:image:height'), '630');
    assert.equal(metaContent(home, 'property', 'og:image:alt'), 'Home');
    assert.equal(
      metaContent(home, 'name', 'twitter:image'),
      'https://example.com/app/og/index.png',
    );
    assert.equal(metaContent(home, 'name', 'twitter:card'), 'summary_large_image');
    const docs = await fs.readFile(path.join(destination, 'docs', 'index.html'), 'utf8');
    assert.equal(metaContent(docs, 'property', 'og:image'), 'https://example.com/app/og/docs.png');
    const manual = await fs.readFile(path.join(destination, 'manual', 'index.html'), 'utf8');
    assert.equal(metaContent(manual, 'property', 'og:image'), 'https://cdn.example/manual.png');
    assert.equal(metaContent(manual, 'name', 'twitter:image'), 'https://cdn.example/manual.png');
    assert.equal(
      report.files.some((file) => file.file === 'og/index.png' && file.route === '/'),
      true,
    );
  });

  it('honours custom templates, dimensions, jpeg format, data callbacks and filters', async () => {
    const sourceDir = await makeStaticSite({
      'index.html': page('Home', [], '<meta name="description" content="Home">'),
      'skip/index.html': page('Skip', [], '<meta name="description" content="Skip">'),
    });
    const assets = await outputDir();
    const template = path.join(assets, 'card.html');
    const logo = path.join(assets, 'logo.png');
    await fs.writeFile(logo, solidPng(32, 32));
    await fs.writeFile(
      template,
      '<!doctype html><html><body class="{{label}}"><h1>{{title}}</h1><p>{{description}}</p><img src="{{logo}}" alt=""></body></html>',
    );
    const destination = await outputDir();
    const report = await prerender(
      ogOptions(sourceDir, {
        destination,
        include: ['/', '/skip'],
        ogImages: {
          template,
          width: 640,
          height: 360,
          format: 'jpeg',
          quality: 60,
          directory: 'cards',
          include: ['/'],
          exclude: ['/skip'],
          data: async ({ route }) => ({
            label: `label-${route.replaceAll('/', '-')}`,
            description: null,
          }),
          style: { logo },
        },
      }),
    );
    assert.equal(report.ok, true);
    const card = await fs.readFile(path.join(destination, 'cards', 'index.jpg'));
    assert.deepEqual(jpegDimensions(card), { width: 640, height: 360 });
    assert.equal(
      await fs.stat(path.join(destination, 'cards', 'skip.jpg')).then(
        () => true,
        () => false,
      ),
      false,
    );
    const home = await fs.readFile(path.join(destination, 'index.html'), 'utf8');
    assert.equal(metaContent(home, 'property', 'og:image'), 'https://example.com/cards/index.jpg');
    assert.equal(metaContent(home, 'property', 'og:image:width'), '640');
    assert.equal(metaContent(home, 'property', 'og:image:height'), '360');
    const skip = await fs.readFile(path.join(destination, 'skip', 'index.html'), 'utf8');
    assert.equal(metaContent(skip, 'property', 'og:image'), null);
    assert.equal(metaContent(skip, 'property', 'og:title'), 'Skip');
  });

  it('supports dry runs and restores cached cards for incremental runs', async () => {
    const sourceDir = await makeStaticSite({
      'index.html': page('Home', [], '<meta name="description" content="Home">'),
      'docs/index.html': page('Docs', [], '<meta name="description" content="Docs">'),
    });
    const dryDestination = await outputDir();
    const dry = await prerender(
      ogOptions(sourceDir, {
        destination: dryDestination,
        include: ['/'],
        dryRun: true,
        ogImages: true,
      }),
    );
    assert.equal(dry.ok, true);
    assert.equal(
      dry.files.some((file) => file.file === 'og/index.png' && file.status === 'dry-run'),
      true,
    );
    assert.equal(
      await fs.stat(path.join(dryDestination, 'og', 'index.png')).then(
        () => true,
        () => false,
      ),
      false,
    );

    const destination = await outputDir();
    const cache = await cachePath();
    const options = ogOptions(sourceDir, {
      destination,
      include: ['/', '/docs'],
      ogImages: true,
      incremental: { cachePath: cache },
    });
    const first = await prerender(options);
    assert.equal(first.ok, true);
    await fs.rm(path.join(destination, 'og', 'docs.png'));
    const second = await prerender(options);
    assert.equal(second.ok, true);
    assert.equal(
      second.routeDetails.every((route) => route.status === 'cached'),
      true,
    );
    const restored = await fs.readFile(path.join(destination, 'og', 'docs.png'));
    assert.deepEqual(pngDimensions(restored), { width: 1200, height: 630 });
    assert.equal(
      second.routeDetails.find((route) => route.route === '/docs').ogImage.file,
      'og/docs.png',
    );
  });

  it('invalidates incremental reuse when the card template changes', async () => {
    const sourceDir = await makeStaticSite({
      'index.html': page('Home', [], '<meta name="description" content="Home">'),
    });
    const assets = await outputDir();
    const template = path.join(assets, 'card.html');
    await fs.writeFile(template, '<html><body><h1>{{title}}</h1></body></html>');
    const destination = await outputDir();
    const cache = await cachePath();
    const options = ogOptions(sourceDir, {
      destination,
      ogImages: { template },
      incremental: { cachePath: cache },
    });
    await prerender(options);
    await fs.writeFile(template, '<html><body><h1>Changed {{title}}</h1></body></html>');
    const report = await prerender(options);
    assert.equal(report.ok, true);
    assert.notEqual(report.routeDetails[0].status, 'cached');
  });
});
