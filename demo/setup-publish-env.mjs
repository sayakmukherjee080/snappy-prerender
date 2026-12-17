import { DEFAULT_ENV_PATH, updateEnvFile } from './publish-env.mjs';

const DEFAULT_ORIGIN = 'https://snappy-prerender.smoldev.com';
const DEFAULT_API_ORIGIN = 'https://psspsst.smolutils.in';

/**
 * Validates and writes FTP publish settings from the environment into .env without printing
 * any credential values.
 * @returns {Promise<void>}
 */
async function main() {
  const required = ['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'FTP_REMOTE_DIR'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const port = Number(process.env.FTP_PORT || 21);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('FTP_PORT must be an integer between 1 and 65535.');
  }

  const secure = String(process.env.FTP_SECURE || 'false').toLowerCase();
  if (!['false', 'true', 'explicit', 'implicit'].includes(secure)) {
    throw new Error('FTP_SECURE must be false, true, explicit or implicit.');
  }

  const origin = process.env.DEMO_ORIGIN || DEFAULT_ORIGIN;
  const apiOrigin = process.env.DEMO_API_ORIGIN || DEFAULT_API_ORIGIN;
  for (const [name, value] of [
    ['DEMO_ORIGIN', origin],
    ['DEMO_API_ORIGIN', apiOrigin],
  ]) {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`${name} must be a valid URL.`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`${name} must use http or https.`);
    }
  }

  const values = {
    FTP_HOST: process.env.FTP_HOST,
    FTP_PORT: String(port),
    FTP_SECURE: secure,
    FTP_USER: process.env.FTP_USER,
    FTP_PASSWORD: process.env.FTP_PASSWORD,
    FTP_REMOTE_DIR: process.env.FTP_REMOTE_DIR,
    DEMO_ORIGIN: origin,
    DEMO_API_ORIGIN: apiOrigin,
  };
  const keys = await updateEnvFile(values);
  process.stdout.write(
    `Wrote ${DEFAULT_ENV_PATH.replace(process.cwd() + '/', '')} with: ${keys.join(', ')}\n`,
  );
}

await main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
});
