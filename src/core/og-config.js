const OG_TAGS_KEYS = ['enabled', 'twitter', 'type', 'image', 'include', 'exclude'];
const OG_IMAGES_KEYS = [
  'enabled',
  'template',
  'width',
  'height',
  'format',
  'quality',
  'directory',
  'include',
  'exclude',
  'data',
  'style',
];
const OG_IMAGE_FORMATS = ['png', 'jpeg'];
const OG_IMAGE_STYLE_KEYS = ['background', 'foreground', 'muted', 'accent', 'fontFamily', 'logo'];
const OG_IMAGE_STYLE_DEFAULTS = Object.freeze({
  background: '#111827',
  foreground: '#f9fafb',
  muted: '#9ca3af',
  accent: '#34d399',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  logo: null,
});

/**
 * Normalises automatic Open Graph tag settings. A boolean selects the default set;
 * the object form adds route filtering, a type resolver and an image fallback.
 * @param {unknown} value
 * @returns {object}
 */
export function normaliseOgTags(value) {
  const base = {
    enabled: false,
    twitter: true,
    type: 'website',
    image: null,
    include: [],
    exclude: [],
  };
  if (value === false || value === null || value === undefined) return base;
  if (value === true) return { ...base, enabled: true };
  if (!isPlainObject(value)) {
    throw new TypeError('ogTags must be false, true or an options object');
  }
  for (const key of Object.keys(value)) {
    if (!OG_TAGS_KEYS.includes(key)) {
      throw new TypeError(`ogTags.${key} is not a recognised option`);
    }
  }
  if (value.enabled !== undefined && typeof value.enabled !== 'boolean') {
    throw new TypeError('ogTags.enabled must be a boolean');
  }
  if (value.twitter !== undefined && typeof value.twitter !== 'boolean') {
    throw new TypeError('ogTags.twitter must be a boolean');
  }
  if (
    value.type !== undefined &&
    typeof value.type !== 'function' &&
    (typeof value.type !== 'string' || value.type.trim().length === 0)
  ) {
    throw new TypeError('ogTags.type must be a non-empty string or a function');
  }
  if (
    value.image !== undefined &&
    value.image !== null &&
    typeof value.image !== 'function' &&
    (typeof value.image !== 'string' || value.image.trim().length === 0)
  ) {
    throw new TypeError('ogTags.image must be a non-empty string, a function or null');
  }
  const include = toArray(value.include ?? []);
  const exclude = toArray(value.exclude ?? []);
  validatePatternLists([
    ['ogTags.include', include],
    ['ogTags.exclude', exclude],
  ]);
  return {
    enabled: value.enabled ?? true,
    twitter: value.twitter ?? true,
    type: typeof value.type === 'string' ? value.type.trim() : (value.type ?? base.type),
    image: typeof value.image === 'string' ? value.image.trim() : (value.image ?? base.image),
    include: [...include],
    exclude: [...exclude],
  };
}

/**
 * Normalises template-based Open Graph image rendering knobs: template source,
 * dimensions, format, output directory, route filters, data callback and style.
 * @param {unknown} value
 * @returns {object}
 */
export function normaliseOgImages(value) {
  const base = {
    enabled: false,
    template: null,
    width: 1200,
    height: 630,
    format: 'png',
    quality: 90,
    directory: 'og',
    include: [],
    exclude: [],
    data: null,
    style: { ...OG_IMAGE_STYLE_DEFAULTS },
  };
  if (value === false || value === null || value === undefined) return base;
  if (value === true) return { ...base, enabled: true, style: { ...base.style } };
  if (!isPlainObject(value)) {
    throw new TypeError('ogImages must be false, true or an options object');
  }
  for (const key of Object.keys(value)) {
    if (!OG_IMAGES_KEYS.includes(key)) {
      throw new TypeError(`ogImages.${key} is not a recognised option`);
    }
  }
  if (value.enabled !== undefined && typeof value.enabled !== 'boolean') {
    throw new TypeError('ogImages.enabled must be a boolean');
  }
  for (const key of ['width', 'height']) {
    if (value[key] !== undefined && (!Number.isInteger(value[key]) || value[key] < 1)) {
      throw new TypeError(`ogImages.${key} must be a positive integer`);
    }
  }
  if (value.format !== undefined && !OG_IMAGE_FORMATS.includes(value.format)) {
    throw new TypeError(`ogImages.format must be one of: ${OG_IMAGE_FORMATS.join(', ')}`);
  }
  if (
    value.quality !== undefined &&
    (!Number.isInteger(value.quality) || value.quality < 0 || value.quality > 100)
  ) {
    throw new TypeError('ogImages.quality must be an integer between 0 and 100');
  }
  if (
    value.template !== undefined &&
    value.template !== null &&
    (typeof value.template !== 'string' || value.template.trim().length === 0)
  ) {
    throw new TypeError('ogImages.template must be a non-empty path or null');
  }
  if (value.data !== undefined && value.data !== null && typeof value.data !== 'function') {
    throw new TypeError('ogImages.data must be a function or null');
  }
  const include = toArray(value.include ?? []);
  const exclude = toArray(value.exclude ?? []);
  validatePatternLists([
    ['ogImages.include', include],
    ['ogImages.exclude', exclude],
  ]);
  const styleInput = value.style ?? {};
  if (!isPlainObject(styleInput)) throw new TypeError('ogImages.style must be an object');
  for (const key of Object.keys(styleInput)) {
    if (!OG_IMAGE_STYLE_KEYS.includes(key)) {
      throw new TypeError(`ogImages.style.${key} is not a recognised option`);
    }
  }
  const style = { ...OG_IMAGE_STYLE_DEFAULTS };
  for (const key of OG_IMAGE_STYLE_KEYS) {
    if (styleInput[key] === undefined) continue;
    if (styleInput[key] === null && key === 'logo') {
      style.logo = null;
      continue;
    }
    if (typeof styleInput[key] !== 'string' || styleInput[key].trim().length === 0) {
      throw new TypeError(
        `ogImages.style.${key} must be a non-empty string${key === 'logo' ? ' or null' : ''}`,
      );
    }
    style[key] = styleInput[key].trim();
  }
  for (const key of ['background', 'foreground', 'muted', 'accent', 'fontFamily']) {
    if (/[;{}<>]/.test(style[key]) || hasControlCharacters(style[key])) {
      throw new TypeError(`ogImages.style.${key} contains unsupported CSS characters`);
    }
  }
  return {
    enabled: value.enabled ?? true,
    template: value.template ? value.template.trim() : null,
    width: value.width ?? base.width,
    height: value.height ?? base.height,
    format: value.format ?? base.format,
    quality: value.quality ?? base.quality,
    directory: normaliseRelativeDirectory(value.directory, 'ogImages.directory', base.directory),
    include: [...include],
    exclude: [...exclude],
    data: value.data ?? null,
    style,
  };
}

// Reports whether a value is a plain object rather than an array or null.
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Normalises a single value or list option into an array, treating null as empty.
function toArray(value) {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

// Reports whether a style value contains ASCII control characters.
function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

// Validates pattern arrays shared by the Open Graph options.
function validatePatternLists(entries) {
  for (const [name, patterns] of entries) {
    for (const pattern of patterns) {
      if (typeof pattern !== 'string' && !(pattern instanceof RegExp)) {
        throw new TypeError(`${name} entries must be strings or RegExp instances`);
      }
    }
  }
}

// Validates a relative output directory that cannot escape the build directory.
function normaliseRelativeDirectory(value, name, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${name} must be a non-empty relative path`);
  }
  const directory = value.trim().replaceAll('\\', '/');
  if (directory.startsWith('/') || /^[a-z]:/i.test(directory)) {
    throw new TypeError(`${name} must be relative to the output directory`);
  }
  const segments = directory.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new TypeError(`${name} must not contain empty, current or parent segments`);
  }
  return segments.join('/');
}
