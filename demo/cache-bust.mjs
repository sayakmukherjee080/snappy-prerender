import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const IMAGE_URL = /(?:https?:)?\/\/[^"'\s<>]+|\/[A-Za-z0-9._~%/-]+\.(?:png|svg)(?:\?[^"'\s<>]*)?/g;

/**
 * Recursively lists files under a directory.
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function listFiles(dir) {
  const files = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(full)));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

/**
 * Appends a short content hash query string to non-hashed image references in generated
 * HTML and JSON, so replaced images get a fresh URL while unchanged images keep their cache.
 * @param {string} siteDir
 * @param {{ skip?: string[], origin?: string }} [options]
 * @returns {Promise<number>} Number of HTML/JSON files changed.
 */
export async function applyCacheBusting(siteDir, { skip = ['before'], origin } = {}) {
  const skipped = skip.map((name) => path.join(siteDir, name));
  const files = (await listFiles(siteDir)).filter(
    (file) => !skipped.some((dir) => file === dir || file.startsWith(`${dir}${path.sep}`)),
  );
  const hashes = new Map();
  for (const file of files.filter((name) => /\.(png|svg)$/i.test(name))) {
    const relative = path.relative(siteDir, file).split(path.sep).join('/');
    const digest = createHash('sha256')
      .update(await fs.readFile(file))
      .digest('hex')
      .slice(0, 10);
    hashes.set(`/${relative}`, digest);
  }
  if (hashes.size === 0) return 0;

  const siteOrigin = origin ? new URL(origin).origin : null;
  const replaceUrl = (match) => {
    const absolute = /^(?:https?:)?\/\//.test(match);
    let parsed;
    let prefix = '';
    if (absolute) {
      if (!siteOrigin) return match;
      try {
        parsed = new URL(match.startsWith('//') ? `https:${match}` : match);
      } catch {
        return match;
      }
      if (parsed.origin !== siteOrigin) return match;
      prefix = match.startsWith('//') ? `//${parsed.host}` : parsed.origin;
    } else {
      try {
        parsed = new URL(match, 'https://placeholder.invalid');
      } catch {
        return match;
      }
    }
    const digest = hashes.get(parsed.pathname);
    if (!digest) return match;
    if (parsed.search && !parsed.search.startsWith('?v=')) return match;
    return `${prefix}${parsed.pathname}?v=${digest}`;
  };

  let changed = 0;
  for (const file of files.filter((name) => /\.(html|json)$/i.test(name))) {
    const original = await fs.readFile(file, 'utf8');
    const updated = original.replace(IMAGE_URL, replaceUrl);
    if (updated !== original) {
      await fs.writeFile(file, updated);
      changed += 1;
    }
  }
  return changed;
}
