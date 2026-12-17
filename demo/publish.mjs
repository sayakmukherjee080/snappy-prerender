import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'basic-ftp';
import { DEFAULT_ENV_PATH, loadEnvFile } from './publish-env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.join(here, 'site');
const FTP_KEYS = [
  'FTP_HOST',
  'FTP_PORT',
  'FTP_SECURE',
  'FTP_USER',
  'FTP_PASSWORD',
  'FTP_REMOTE_DIR',
];

/**
 * Reads a flag from argv.
 * @param {string} name
 * @returns {boolean}
 */
function hasFlag(name) {
  return process.argv.includes(name);
}

/**
 * Maps FTP_SECURE to the value basic-ftp expects.
 * @param {string | undefined} value
 * @returns {boolean | 'implicit'}
 */
function parseSecure(value) {
  const normalized = String(value ?? 'false').toLowerCase();
  if (normalized === 'implicit') return 'implicit';
  if (['true', 'explicit', '1', 'yes'].includes(normalized)) return true;
  return false;
}

/**
 * Loads .env and merges explicit process variables, keeping credentials out of the build child.
 * @returns {Promise<Record<string, string>>}
 */
async function readPublishEnv() {
  const fileEnv = await loadEnvFile(DEFAULT_ENV_PATH);
  const env = { ...fileEnv };
  for (const key of [...FTP_KEYS, 'DEMO_ORIGIN', 'DEMO_API_ORIGIN']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  const required = [
    'FTP_HOST',
    'FTP_USER',
    'FTP_PASSWORD',
    'FTP_REMOTE_DIR',
    'DEMO_ORIGIN',
    'DEMO_API_ORIGIN',
  ];
  const missing = required.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required publish variables: ${missing.join(', ')}`);
  }
  for (const key of ['DEMO_ORIGIN', 'DEMO_API_ORIGIN']) {
    let url;
    try {
      url = new URL(env[key]);
    } catch {
      throw new Error(`${key} must be a valid URL.`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`${key} must use http or https.`);
    }
  }
  const port = Number(env.FTP_PORT ?? 21);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('FTP_PORT must be an integer between 1 and 65535.');
  }
  env.FTP_PORT = String(port);
  return env;
}

/**
 * Runs the demo build with only the public origins, not FTP credentials, in the child env.
 * @param {Record<string, string>} env
 */
function runBuild(env) {
  const childEnv = {
    ...process.env,
    DEMO_ORIGIN: env.DEMO_ORIGIN,
    DEMO_API_ORIGIN: env.DEMO_API_ORIGIN,
  };
  for (const key of FTP_KEYS) delete childEnv[key];
  const result = spawnSync(process.execPath, [path.join(here, 'build.mjs')], {
    cwd: here,
    env: childEnv,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`Demo build exited with status ${result.status}.`);
  }
}

/**
 * Counts files in a directory tree for the upload summary.
 * @param {string} dir
 * @returns {Promise<number>}
 */
async function countFiles(dir) {
  let total = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? await countFiles(full) : 1;
  }
  return total;
}

/**
 * Copies the deployable site to a staging directory, excluding the unprerendered before build.
 * @param {boolean} includeBefore
 * @returns {Promise<string>}
 */
async function createUploadDir(includeBefore) {
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), 'snappy-publish-'));
  const beforeDir = path.join(siteDir, 'before');
  await fs.cp(siteDir, staging, {
    recursive: true,
    filter: (source) =>
      includeBefore || (source !== beforeDir && !source.startsWith(`${beforeDir}${path.sep}`)),
  });
  return staging;
}

/**
 * Opens an authenticated FTP/FTPS connection.
 * @param {Client} client
 * @param {Record<string, string>} env
 */
async function connectFtp(client, env) {
  await client.access({
    host: env.FTP_HOST,
    port: Number(env.FTP_PORT ?? 21),
    user: env.FTP_USER,
    password: env.FTP_PASSWORD,
    secure: parseSecure(env.FTP_SECURE),
  });
}

/**
 * Uploads the built site over FTP/FTPS and reports only non-sensitive summary details.
 * @param {Record<string, string>} env
 */
async function upload(env) {
  const staging = await createUploadDir(hasFlag('--include-before'));
  const client = new Client(60_000);
  client.ftp.verbose = false;
  try {
    const files = await countFiles(staging);
    await connectFtp(client, env);
    await client.uploadFromDir(staging, env.FTP_REMOTE_DIR);
    process.stdout.write(`Uploaded ${files} files to FTP port ${env.FTP_PORT}.\n`);
  } finally {
    client.close();
    await fs.rm(staging, { recursive: true, force: true });
  }
}

/**
 * Checks FTP login without building or uploading.
 * @param {Record<string, string>} env
 */
async function checkFtp(env) {
  const client = new Client(60_000);
  client.ftp.verbose = false;
  try {
    await connectFtp(client, env);
    process.stdout.write('FTP login OK.\n');
  } finally {
    client.close();
  }
}

/**
 * Builds the demo and pushes the deployable static output to the configured FTP target.
 * @returns {Promise<void>}
 */
async function main() {
  const env = await readPublishEnv();
  if (hasFlag('--check-ftp')) {
    await checkFtp(env);
    return;
  }
  if (!hasFlag('--skip-build')) runBuild(env);
  await fs.access(path.join(siteDir, 'index.html')).catch(() => {
    throw new Error('Built site is missing index.html. Run without --skip-build first.');
  });
  await upload(env);
}

await main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
});
