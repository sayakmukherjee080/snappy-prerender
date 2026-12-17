import fs from 'node:fs/promises';
import path from 'node:path';
import { matchesPattern, normaliseRoute, toPublicPath } from './routes.js';

const REMOTE_OR_DATA = /^(?:https?:|data:)/i;
const LOGO_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};
const TOKEN_PATTERN = /\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g;

/**
 * Maps a route to its generated Open Graph image path under the configured output
 * directory. The root route is index.<ext>; other routes keep their path segments.
 * @param {string} route
 * @param {{ directory: string, format: string }} options
 * @returns {string}
 */
export function routeToOgImageFile(route, { directory, format }) {
  const normalised = normaliseRoute(route);
  const extension = format === 'jpeg' ? 'jpg' : 'png';
  const relative =
    normalised === '/' ? `index.${extension}` : `${normalised.slice(1)}.${extension}`;
  return `${directory}/${relative}`;
}

/**
 * Builds the public absolute URL for a generated card image, using the page origin
 * so single-mode locale domains point their cards at the same host.
 * @param {{ file: string, pageUrl: string | null, config: object }} input
 * @returns {string}
 */
export function ogImagePublicUrl({ file, pageUrl, config }) {
  let origin;
  try {
    origin = new URL(pageUrl ?? config.metadata.siteUrl).origin;
  } catch {
    origin = new URL(config.metadata.siteUrl).origin;
  }
  const publicPath = toPublicPath(`/${file}`, config.base);
  return `${origin}${encodePathSpaces(publicPath)}`;
}

/**
 * Reports whether a route falls inside the configured ogImages include and exclude
 * lists. Empty include means every route.
 * @param {string} route
 * @param {{ include: Array<string | RegExp>, exclude: Array<string | RegExp> }} options
 * @returns {boolean}
 */
export function shouldGenerateOgImage(route, options) {
  if (options.include.length > 0) {
    if (!options.include.some((pattern) => matchesPattern(route, pattern))) return false;
  }
  return !options.exclude.some((pattern) => matchesPattern(route, pattern));
}

/**
 * Replaces {{token}} placeholders in a custom card template with HTML-escaped field
 * values. Unknown or empty fields become an empty string.
 * @param {string} template
 * @param {Record<string, unknown>} fields
 * @returns {string}
 */
export function renderCardTemplate(template, fields) {
  return template.replace(TOKEN_PATTERN, (_match, key) => {
    const value = fields[key];
    if (value === null || value === undefined) return '';
    return escapeHtml(String(value));
  });
}

/**
 * Builds the built-in 1200x630-style card document from route metadata and the
 * validated style knobs. Text is escaped; CSS values come from validated config.
 * @param {{ fields: Record<string, string>, style: object, width: number, height: number, logo: string | null }} input
 * @returns {string}
 */
export function buildDefaultCardHtml({ fields, style, width, height, logo }) {
  const scale = Math.min(width / 1200, height / 630);
  const pad = Math.round(Math.max(24, 64 * scale));
  const brandSize = Math.round(Math.max(16, 30 * scale));
  const titleSize = Math.round(Math.max(24, 68 * scale));
  const descSize = Math.round(Math.max(14, 26 * scale));
  const footSize = Math.round(Math.max(12, 18 * scale));
  const logoSize = Math.round(Math.max(32, 96 * scale));
  const gap = Math.round(Math.max(10, 24 * scale));
  const title = fields.title || fields.siteName || fields.route || 'Open Graph card';
  const siteName = fields.siteName || '';
  const description = fields.description || '';
  const displayUrl = (fields.url || fields.route || '').replace(/^https?:\/\//i, '');
  const logoMarkup = logo ? `<img class="logo" src="${escapeHtml(logo)}" alt="" />` : '';
  const brandMarkup = siteName ? `<div class="brand">${escapeHtml(siteName)}</div>` : '';
  const topMarkup =
    logoMarkup || brandMarkup ? `<div class="top">${logoMarkup}${brandMarkup}</div>` : '';
  const descriptionMarkup = description
    ? `<p class="description">${escapeHtml(description)}</p>`
    : '';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { width: ${width}px; height: ${height}px; margin: 0; overflow: hidden; }
  body { background: ${style.background}; color: ${style.foreground}; font-family: ${style.fontFamily}; }
  .card { width: 100%; height: 100%; padding: ${pad}px; display: flex; flex-direction: column; justify-content: space-between; gap: ${gap}px; }
  .top { display: flex; align-items: center; gap: ${gap}px; min-height: ${logoSize}px; }
  .logo { display: block; width: ${logoSize}px; height: ${logoSize}px; object-fit: contain; flex: none; }
  .brand { min-width: 0; overflow: hidden; color: ${style.foreground}; font-size: ${brandSize}px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; text-overflow: ellipsis; white-space: nowrap; }
  .main { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: ${Math.round(gap * 0.8)}px; }
  .title { margin: 0; display: -webkit-box; overflow: hidden; color: ${style.foreground}; font-size: ${titleSize}px; font-weight: 800; letter-spacing: -0.04em; line-height: 1.04; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
  .description { margin: 0; display: -webkit-box; overflow: hidden; color: ${style.muted}; font-size: ${descSize}px; line-height: 1.4; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
  .bottom { display: flex; align-items: center; justify-content: space-between; gap: ${gap}px; color: ${style.muted}; font-size: ${footSize}px; line-height: 1.3; }
  .url { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rule { flex: none; width: ${Math.round(Math.max(36, 96 * scale))}px; height: ${Math.round(Math.max(4, 10 * scale))}px; border-radius: 999px; background: ${style.accent}; }
</style>
</head>
<body>
  <div class="card">
    ${topMarkup}
    <div class="main">
      <h1 class="title">${escapeHtml(title)}</h1>
      ${descriptionMarkup}
    </div>
    <div class="bottom">
      <span class="url">${escapeHtml(displayUrl)}</span>
      <span class="rule" aria-hidden="true"></span>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Creates the card renderer used by the write pipeline. Template and logo resources are
 * loaded once per run; every card gets its own browser context for isolation.
 * @param {{ browser: object, config: object, log?: object }} input
 * @returns {Promise<{ render: (input: { route: string, meta: object, prepared: object }) => Promise<Buffer> } | null>}
 */
export async function createOgCardRenderer({ browser, config }) {
  if (!config.ogImages?.enabled || config.saveAs !== 'html') return null;
  const options = config.ogImages;
  const customTemplate = options.template
    ? await readTextAsset(options.template, 'ogImages.template')
    : null;
  const logo = await resolveLogo(options.style.logo);

  return {
    async render({ route, meta, prepared }) {
      const fields = await buildCardFields({ route, meta, prepared, config, logo });
      const html = customTemplate
        ? renderCardTemplate(customTemplate, fields)
        : buildDefaultCardHtml({
            fields,
            style: options.style,
            width: options.width,
            height: options.height,
            logo,
          });
      const context = await browser.newContext({
        viewport: { width: options.width, height: options.height },
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
      });
      try {
        const page = await context.newPage();
        await page.setContent(html, { waitUntil: 'load', timeout: config.timeout });
        await page.evaluate(async () => {
          if (document.fonts?.ready) await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        });
        return await page.screenshot({
          type: options.format === 'jpeg' ? 'jpeg' : 'png',
          ...(options.format === 'jpeg' ? { quality: options.quality } : {}),
          fullPage: false,
          animations: 'disabled',
          caret: 'hide',
        });
      } finally {
        await context.close();
      }
    },
  };
}

// Builds the token map passed to custom templates and the built-in layout. A data
// callback may override any field with a primitive value before rendering.
async function buildCardFields({ route, meta, prepared, config, logo }) {
  const style = config.ogImages.style;
  const fields = {
    title: prepared.title || prepared.siteName || route,
    description: prepared.description || '',
    siteName: prepared.siteName || '',
    url: prepared.url || '',
    route: normaliseRoute(route),
    type: prepared.type || '',
    locale: meta.lang || meta.ogLocale || '',
    logo: logo || '',
    background: style.background,
    foreground: style.foreground,
    muted: style.muted,
    accent: style.accent,
    fontFamily: style.fontFamily,
    width: String(config.ogImages.width),
    height: String(config.ogImages.height),
  };
  if (!config.ogImages.data) return fields;
  const custom = await config.ogImages.data({
    route,
    meta,
    url: prepared.url,
    type: prepared.type,
    title: prepared.title,
    description: prepared.description,
    siteName: prepared.siteName,
    config,
  });
  if (custom === null || custom === undefined) return fields;
  if (typeof custom !== 'object' || Array.isArray(custom)) {
    throw new TypeError('ogImages.data must return an object or null');
  }
  for (const [key, value] of Object.entries(custom)) {
    if (value !== null && value !== undefined && typeof value === 'object') {
      throw new TypeError(`ogImages.data.${key} must be a string, number, boolean or null`);
    }
    fields[key] = value === null || value === undefined ? '' : String(value);
  }
  return fields;
}

// Reads a text asset relative to the current working directory.
async function readTextAsset(file, label) {
  try {
    return await fs.readFile(path.resolve(file), 'utf8');
  } catch (error) {
    throw new Error(`${label} could not be read: ${error.message}`);
  }
}

// Resolves logo paths to data URLs so the card browser needs no file-server origin.
async function resolveLogo(value) {
  if (!value) return null;
  if (REMOTE_OR_DATA.test(value)) return value;
  const file = path.resolve(value);
  const extension = path.extname(file).toLowerCase();
  const mime = LOGO_MIME[extension];
  if (!mime) {
    throw new TypeError(
      'ogImages.style.logo must be a png, jpeg, gif, webp, svg or avif file or an http(s)/data URL',
    );
  }
  let buffer;
  try {
    buffer = await fs.readFile(file);
  } catch (error) {
    throw new Error(`ogImages.style.logo could not be read: ${error.message}`);
  }
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

// Escapes text for HTML content and quoted attribute values.
function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Encodes spaces in the generated public path while keeping path separators intact.
function encodePathSpaces(value) {
  return value.replace(/ /g, '%20');
}
