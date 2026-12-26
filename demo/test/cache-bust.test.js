import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { applyCacheBusting } from '../cache-bust.mjs';

const tempDirs = [];
const origin = 'https://snappy-prerender.smoldev.com';

after(async () => {
  for (const dir of tempDirs) await fs.rm(dir, { recursive: true, force: true });
});

/**
 * Creates a temporary site fixture for one cache-busting test.
 * @returns {Promise<string>}
 */
async function makeSite() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snappy-cache-'));
  tempDirs.push(dir);
  for (const [name, contents] of Object.entries({
    'logo.png': 'logo-file',
    'og/index.png': 'root-og',
    'after/og/index.png': 'after-og',
    'after/logo.png': 'after-logo',
    'before/logo.png': 'before-logo',
    'before/index.html': '<img src="/logo.png">',
    'index.html': [
      '<link rel="icon" href="/logo.png">',
      '<link rel="icon" href="/logo.png?v=old">',
      '<img src="/og/index.png">',
      '<img src="/after/og/index.png">',
      '<meta property="og:image" content="https://snappy-prerender.smoldev.com/after/og/index.png">',
      '<img src="https://external.example/logo.png">',
      '<img src="/after/logo.png">',
      '<img src="/before/logo.png">',
    ].join('\n'),
    'comparison.json': JSON.stringify({
      image: 'https://snappy-prerender.smoldev.com/og/index.png',
      external: 'https://external.example/og/index.png',
    }),
  })) {
    const file = path.join(dir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, contents);
  }
  return dir;
}

/**
 * Returns the cache-busting suffix for one fixture file.
 * @param {string} dir
 * @param {string} name
 * @returns {Promise<string>}
 */
async function suffix(dir, name) {
  const digest = createHash('sha256')
    .update(await fs.readFile(path.join(dir, name)))
    .digest('hex')
    .slice(0, 10);
  return `?v=${digest}`;
}

describe('cache busting', () => {
  it('hashes local image references without rewriting external or skipped paths', async () => {
    const dir = await makeSite();
    const changed = await applyCacheBusting(dir, { origin });
    assert.ok(changed >= 2);

    const html = await fs.readFile(path.join(dir, 'index.html'), 'utf8');
    const logo = await suffix(dir, 'logo.png');
    const og = await suffix(dir, 'og/index.png');
    const afterOg = await suffix(dir, 'after/og/index.png');
    const afterLogo = await suffix(dir, 'after/logo.png');

    assert.match(html, new RegExp(`href="/logo\\.png${logo.replace('?', '\\?')}"`));
    assert.match(html, new RegExp(`src="/og/index\\.png${og.replace('?', '\\?')}"`));
    assert.match(html, new RegExp(`src="/after/og/index\\.png${afterOg.replace('?', '\\?')}"`));
    assert.match(
      html,
      new RegExp(
        `content="https://snappy-prerender\\.smoldev\\.com/after/og/index\\.png${afterOg.replace('?', '\\?')}"`,
      ),
    );
    assert.match(html, new RegExp(`src="/after/logo\\.png${afterLogo.replace('?', '\\?')}"`));
    assert.match(html, /src="https:\/\/external\.example\/logo\.png"/);
    assert.match(html, /src="\/before\/logo\.png"/);

    const comparison = JSON.parse(await fs.readFile(path.join(dir, 'comparison.json'), 'utf8'));
    assert.equal(comparison.image, `https://snappy-prerender.smoldev.com/og/index.png${og}`);
    assert.equal(comparison.external, 'https://external.example/og/index.png');
    assert.equal(
      await fs.readFile(path.join(dir, 'before/index.html'), 'utf8'),
      '<img src="/logo.png">',
    );
  });

  it('is idempotent on a second run', async () => {
    const dir = await makeSite();
    await applyCacheBusting(dir, { origin });
    const first = await fs.readFile(path.join(dir, 'index.html'), 'utf8');
    const changed = await applyCacheBusting(dir, { origin });
    assert.equal(changed, 0);
    assert.equal(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), first);
  });
});
