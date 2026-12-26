import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { launchBrowser } from '../../src/core/browser.js';
import { resolveConfig } from '../../src/core/config.js';
import { prerender } from '../../src/core/index.js';
import { startStaticServer } from '../../src/core/server.js';
import { cleanup, makeStaticSite } from './support.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.join(here, '..', 'fixtures');

const silentLog = {
  info() {},
  warn() {},
  error() {},
  debug() {},
};

const singleLocale = {
  mode: 'single',
  active: 'fr',
  default: 'en',
  hreflang: true,
  list: [
    { code: 'en', url: 'https://example.com' },
    { code: 'fr', url: 'https://fr.example.com' },
  ],
};

after(cleanup);

// Reads Linux process metadata so tests can confirm launched browser children exit.
function readProcessTable() {
  if (process.platform !== 'linux') return null;
  let entries;
  try {
    entries = readdirSync('/proc').filter((name) => /^\d+$/.test(name));
  } catch {
    return null;
  }
  const table = [];
  for (const name of entries) {
    try {
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      const end = stat.lastIndexOf(')');
      const fields = stat.slice(end + 2).split(' ');
      table.push({ pid: Number(name), ppid: Number(fields[1]) });
    } catch {
      // The process exited between listing /proc and reading its stat entry.
    }
  }
  return table;
}

// Lists every live descendant PID of this test process.
function descendantPids(rootPid) {
  const table = readProcessTable();
  if (!table) return null;
  const children = new Map();
  for (const row of table) {
    if (!children.has(row.ppid)) children.set(row.ppid, []);
    children.get(row.ppid).push(row.pid);
  }
  const result = [];
  const queue = [rootPid];
  while (queue.length > 0) {
    const current = queue.shift();
    for (const child of children.get(current) ?? []) {
      result.push(child);
      queue.push(child);
    }
  }
  return result;
}

// Waits for the captured browser process tree to disappear after browser.close().
async function waitForProcessesToExit(pids, timeoutMs = 5000) {
  if (pids.length === 0) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const table = readProcessTable();
    if (!table) return true;
    const alive = new Set(table.map((row) => row.pid));
    if (pids.every((pid) => !alive.has(pid))) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const alive = new Set((readProcessTable() ?? []).map((row) => row.pid));
  return pids.every((pid) => !alive.has(pid));
}

function pngDimensions(buffer) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function metaContent(html, attribute, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const tag = tags.find((candidate) => new RegExp(`${attribute}="${escaped}"`).test(candidate));
  return tag?.match(/content="([^"]*)"/i)?.[1] ?? null;
}

describe('prerender integration: Blood Browser compatibility', () => {
  let localeSourceDir;

  before(async () => {
    localeSourceDir = await makeStaticSite({});
    const root = path.join(fixtureRoot, 'react19-locale-app');
    await build({
      root,
      logLevel: 'silent',
      build: { outDir: localeSourceDir, emptyOutDir: true },
    });
  });

  it('launches explicit blood, renders a page and closes with no orphan process', async () => {
    const baseline = new Set(descendantPids(process.pid) ?? []);
    const launched = await launchBrowser(
      resolveConfig({ browser: 'blood', logLevel: 'silent' }),
      silentLog,
    );
    const allDescendants = descendantPids(process.pid);
    const pids =
      allDescendants === null ? null : allDescendants.filter((pid) => !baseline.has(pid));
    const site = await makeStaticSite({
      'index.html':
        '<!doctype html><html><head><title>Blood</title></head><body><h1>Blood render</h1><script src="/app.js"></script></body></html>',
      'app.js': 'document.body.dataset.rendered = "yes";',
    });
    const server = await startStaticServer({ dir: site, base: '/' });
    try {
      assert.equal(launched.kind, 'blood');
      assert.equal(launched.source, 'Blood Browser');
      const page = await launched.browser.newPage();
      await page.goto(`${server.origin}/`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => document.body.dataset.rendered === 'yes');
      assert.equal(await page.textContent('h1'), 'Blood render');
      await page.close();
    } finally {
      await launched.browser.close();
      await server.close();
    }
    if (pids !== null) {
      assert.ok(pids.length > 0, 'expected Blood Browser child processes while running');
      assert.equal(await waitForProcessesToExit(pids), true, 'Blood Browser left orphan processes');
      const remaining = (descendantPids(process.pid) ?? []).filter((pid) => !baseline.has(pid));
      assert.deepEqual(remaining, [], 'Blood Browser left descendant processes after close');
    }
  });

  it('selects Blood first for default browser auto', async () => {
    const messages = [];
    const log = {
      info: (message) => messages.push(String(message)),
      warn() {},
      error() {},
      debug() {},
    };
    const sourceDir = await makeStaticSite({
      'index.html':
        '<!doctype html><html><head><title>Auto</title></head><body><h1>Auto</h1></body></html>',
    });
    const destination = await makeStaticSite({});
    const report = await prerender(
      {
        sourceDir,
        destination,
        cleanDestination: true,
        crawl: false,
        verify: false,
        audit: false,
        logLevel: 'silent',
      },
      { log },
    );
    assert.equal(report.ok, true);
    assert.equal(
      messages.includes('Browser: Blood Browser'),
      true,
      `expected default auto to launch Blood Browser, got: ${messages.join(' | ')}`,
    );
  });

  it('still supports explicit browser chrome as the opt-out path', async (t) => {
    const baseline = new Set(descendantPids(process.pid) ?? []);
    let launched;
    try {
      launched = await launchBrowser(
        resolveConfig({ browser: 'chrome', logLevel: 'silent' }),
        silentLog,
      );
    } catch (error) {
      t.skip(`system Chrome unavailable: ${error.message.split('\n')[0]}`);
      return;
    }
    const allDescendants = descendantPids(process.pid);
    const pids =
      allDescendants === null ? null : allDescendants.filter((pid) => !baseline.has(pid));
    try {
      assert.equal(launched.kind, 'chromium');
      assert.equal(launched.source, 'system chrome');
      const page = await launched.browser.newPage();
      await page.setContent('<h1>Chrome render</h1>');
      assert.equal(await page.textContent('h1'), 'Chrome render');
      await page.close();
    } finally {
      await launched.browser.close();
    }
    if (pids !== null && pids.length > 0) {
      assert.equal(await waitForProcessesToExit(pids), true, 'Chrome left orphan processes');
    }
  });

  it('hydrates, verifies, seeds locale and renders a PNG OG card through Blood', async () => {
    const destination = await makeStaticSite({});
    const report = await prerender({
      sourceDir: localeSourceDir,
      destination,
      cleanDestination: true,
      browser: 'blood',
      include: ['/'],
      crawl: false,
      verify: true,
      audit: false,
      logLevel: 'silent',
      captureFormState: false,
      captureRuntimeStyles: false,
      freezeTime: '2026-05-04T12:00:00Z',
      randomSeed: 7,
      timezone: 'UTC',
      locales: singleLocale,
      seoLocale: {
        code: 'fr',
        source: 'localStorage',
        inject: true,
        overwrite: true,
        forceHtmlLang: true,
      },
      metadata: {
        siteUrl: 'https://fr.example.com',
        siteName: 'Example',
        trailingSlash: 'always',
      },
      ogImages: true,
    });
    assert.equal(report.ok, true, JSON.stringify(report.errors));
    assert.equal(report.verification.ok, true);
    const verification = report.verification.routes.find((route) => route.route === '/');
    assert.equal(verification.mode, 'hydrated');
    assert.deepEqual(verification.hydrationErrors, []);
    assert.equal(
      report.routeDetails.find((route) => route.route === '/').ogImage.file,
      'og/index.png',
    );

    const html = await fs.readFile(path.join(destination, 'index.html'), 'utf8');
    assert.match(html, /<html lang="fr"/);
    assert.match(html, /Accueil/);
    assert.match(html, /2026-05-04T12:00:00\.000Z/);
    assert.equal(metaContent(html, 'property', 'og:image'), 'https://fr.example.com/og/index.png');
    assert.equal(metaContent(html, 'name', 'twitter:card'), 'summary_large_image');

    const card = await fs.readFile(path.join(destination, 'og', 'index.png'));
    assert.deepEqual(pngDimensions(card), { width: 1200, height: 630 });
  });

  it('captures fetched JSON and applies timezone overrides through Blood', async () => {
    const sourceDir = await makeStaticSite({
      'index.html': [
        '<!doctype html><html><head><title>Home page</title>',
        "<script>fetch('/api/data.json').then((r) => r.json()).then((d) => {",
        'document.title = d.title; document.body.dataset.tz = Intl.DateTimeFormat().resolvedOptions().timeZone;',
        '});</script></head><body><h1>Home page</h1></body></html>',
      ].join(''),
      'api/data.json': JSON.stringify({ title: 'cached title' }),
    });
    const report = await prerender({
      sourceDir,
      browser: 'blood',
      verify: false,
      audit: false,
      logLevel: 'silent',
      timezone: 'America/New_York',
      cacheAjaxRequests: true,
    });
    assert.equal(report.ok, true, JSON.stringify(report.errors));
    const html = await fs.readFile(path.join(sourceDir, 'index.html'), 'utf8');
    assert.match(html, /cached title/);
    assert.match(html, /window\.snapStore=/);
    assert.match(html, /data-tz="America\/New_York"/);
  });
});
