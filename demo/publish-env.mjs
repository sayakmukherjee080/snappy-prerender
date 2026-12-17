import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_ENV_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '.env',
);
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

/**
 * Formats one value for a .env line, quoting values that contain whitespace, quotes or shell
 * metacharacters so the parser reads them back unchanged.
 * @param {string} value
 * @returns {string}
 */
export function formatEnvValue(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(text)) return text;
  return JSON.stringify(text);
}

/**
 * Parses KEY=VALUE lines from .env text without expanding variables or executing anything.
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseEnvText(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(ENV_LINE);
    if (!match) continue;
    const key = match[1];
    let raw = match[2].trim();
    if (raw.startsWith('"')) {
      try {
        values[key] = String(JSON.parse(raw));
      } catch {
        values[key] = raw.slice(1).replace(/"$/, '');
      }
      continue;
    }
    if (raw.startsWith("'")) {
      values[key] = raw.slice(1).replace(/'$/, '');
      continue;
    }
    raw = raw.replace(/\s+#.*$/, '').trim();
    values[key] = raw;
  }
  return values;
}

/**
 * Reads the publish environment file. Callers must never log the returned values.
 * @param {string} [file]
 * @returns {Promise<Record<string, string>>}
 */
export async function loadEnvFile(file = DEFAULT_ENV_PATH) {
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(
        `Missing ${path.relative(process.cwd(), file) || '.env'}. Run the setup script or create it from .env.example.`,
      );
    }
    throw error;
  }
  return parseEnvText(text);
}

/**
 * Updates known keys in .env while preserving comments and unrelated lines, writes the file
 * with owner-only permissions, and returns only the key names that were written.
 * @param {Record<string, string>} values
 * @param {string} [file]
 * @returns {Promise<string[]>}
 */
export async function updateEnvFile(values, file = DEFAULT_ENV_PATH) {
  const existing = await fs.readFile(file, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const lines = existing ? existing.split(/\r?\n/) : [];
  const written = new Set();
  const next = lines.map((line) => {
    const match = line.match(ENV_LINE);
    if (!match || !(match[1] in values)) return line;
    written.add(match[1]);
    return `${match[1]}=${formatEnvValue(values[match[1]])}`;
  });
  for (const [key, value] of Object.entries(values)) {
    if (written.has(key)) continue;
    next.push(`${key}=${formatEnvValue(value)}`);
  }
  while (next.length > 0 && next.at(-1) === '') next.pop();
  const header = existing ? '' : '# snappy-prerender demo publish configuration\n';
  const contents = `${header}${next.join('\n')}\n`;
  await fs.writeFile(file, contents, { mode: 0o600 });
  await fs.chmod(file, 0o600);
  return Object.keys(values);
}
