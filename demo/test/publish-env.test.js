import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { formatEnvValue, loadEnvFile, parseEnvText, updateEnvFile } from '../publish-env.mjs';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) await fs.rm(dir, { recursive: true, force: true });
});

/**
 * Creates a temporary directory for one .env test.
 * @returns {Promise<string>}
 */
async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'snappy-env-'));
  tempDirs.push(dir);
  return dir;
}

describe('publish env file', () => {
  it('parses comments, quoted values and exports', () => {
    const values = parseEnvText(
      [
        '# comment',
        'export FTP_HOST=ftp.example.com',
        'FTP_PASSWORD="p@ss # word"',
        'FTP_REMOTE_DIR=/public_html',
        "DEMO_ORIGIN='https://snappy-prerender.smoldev.com'",
      ].join('\n'),
    );
    assert.equal(values.FTP_HOST, 'ftp.example.com');
    assert.equal(values.FTP_PASSWORD, 'p@ss # word');
    assert.equal(values.FTP_REMOTE_DIR, '/public_html');
    assert.equal(values.DEMO_ORIGIN, 'https://snappy-prerender.smoldev.com');
  });

  it('formats values and round-trips special characters', () => {
    const value = 'p@ss # "word"';
    const line = `FTP_PASSWORD=${formatEnvValue(value)}`;
    assert.equal(parseEnvText(line).FTP_PASSWORD, value);
    assert.equal(formatEnvValue('plain-value'), 'plain-value');
  });

  it('updates known keys while preserving comments and unrelated lines', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, '.env');
    await fs.writeFile(file, '# keep me\nFTP_HOST=old\nOTHER=value\nFTP_USER=old-user\n');
    const written = await updateEnvFile(
      {
        FTP_HOST: 'ftp.example.com',
        FTP_USER: 'user',
        FTP_PASSWORD: 'p@ss # word',
        FTP_REMOTE_DIR: '/public_html',
      },
      file,
    );
    assert.deepEqual(written, ['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'FTP_REMOTE_DIR']);
    const text = await fs.readFile(file, 'utf8');
    assert.match(text, /# keep me/);
    assert.match(text, /OTHER=value/);
    const values = await loadEnvFile(file);
    assert.equal(values.FTP_HOST, 'ftp.example.com');
    assert.equal(values.FTP_USER, 'user');
    assert.equal(values.FTP_PASSWORD, 'p@ss # word');
    assert.equal(values.FTP_REMOTE_DIR, '/public_html');
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  });
});
