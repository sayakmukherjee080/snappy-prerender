import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allocateFreePort,
  bloodAuthHeaders,
  bloodDiscoveryUrl,
  bloodEndpoint,
  bloodLaunchSpec,
  bloodServeArgs,
  createBearerToken,
  probeBloodCdp,
  resolveBloodLauncher,
  waitForBloodCdp,
  wrapBloodBrowser,
} from '../../src/core/blood-browser.js';

describe('resolveBloodLauncher', () => {
  it('returns the resolved launcher path when it exists', () => {
    const launcher = resolveBloodLauncher({
      resolve: (specifier) => {
        assert.equal(specifier, '@context-dot-dev/blood-browser/launcher.cjs');
        return '/opt/blood/launcher.cjs';
      },
      exists: () => true,
    });
    assert.equal(launcher, '/opt/blood/launcher.cjs');
  });

  it('throws a clear error when the package cannot be resolved', () => {
    assert.throws(
      () =>
        resolveBloodLauncher({
          resolve: () => {
            const error = new Error('Cannot find module');
            error.code = 'MODULE_NOT_FOUND';
            throw error;
          },
          exists: () => true,
        }),
      /Blood Browser is unavailable: could not resolve @context-dot-dev\/blood-browser\/launcher\.cjs/,
    );
  });

  it('throws a clear error when the launcher file is missing', () => {
    assert.throws(
      () =>
        resolveBloodLauncher({
          resolve: () => '/missing/launcher.cjs',
          exists: () => false,
        }),
      /Blood Browser is unavailable: launcher not found at \/missing\/launcher\.cjs/,
    );
  });
});

describe('allocateFreePort', () => {
  it('allocates an ephemeral loopback port', async () => {
    const port = await allocateFreePort();
    assert.equal(Number.isInteger(port), true);
    assert.equal(port > 0 && port < 65536, true);
  });
});

describe('bloodServeArgs', () => {
  it('builds the CDP serve arguments without the bearer token', () => {
    assert.deepEqual(bloodServeArgs(4567), [
      'serve',
      '--cdp',
      '--host',
      '127.0.0.1',
      '--port',
      '4567',
      '--no-first-page',
      '--allow-private-networks',
    ]);
  });
});

describe('createBearerToken', () => {
  it('creates a random 32-byte hex token', () => {
    const first = createBearerToken();
    const second = createBearerToken();
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.notEqual(first, second);
  });
});

describe('bloodLaunchSpec', () => {
  it('passes the token only through the child environment', () => {
    const parentEnv = { PATH: '/usr/bin' };
    const spec = bloodLaunchSpec({
      launcher: '/opt/blood/launcher.cjs',
      port: 4567,
      token: 'secret-token',
      execPath: '/usr/bin/node',
      env: parentEnv,
    });
    assert.equal(spec.command, '/usr/bin/node');
    assert.deepEqual(spec.args, ['/opt/blood/launcher.cjs', ...bloodServeArgs(4567)]);
    assert.equal(
      spec.args.some((arg) => arg.includes('secret-token')),
      false,
    );
    assert.equal(spec.args.includes('--token'), false);
    assert.equal(spec.env.BLOOD_BROWSER_TOKEN, 'secret-token');
    assert.equal(spec.env.PATH, '/usr/bin');
    assert.equal(parentEnv.BLOOD_BROWSER_TOKEN, undefined);
  });
});

describe('blood CDP discovery helpers', () => {
  it('builds loopback endpoint URLs and authorization headers', () => {
    assert.equal(bloodEndpoint(9222), 'http://127.0.0.1:9222');
    assert.equal(bloodDiscoveryUrl(9222), 'http://127.0.0.1:9222/json/version');
    assert.deepEqual(bloodAuthHeaders('abc'), { Authorization: 'Bearer abc' });
  });

  it('probes discovery with GET and a bearer token', async () => {
    const version = { Browser: 'Chrome/151', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/cdp' };
    let request;
    const ready = await probeBloodCdp({
      port: 9222,
      token: 'tok',
      fetchImpl: async (url, options) => {
        request = { url, options };
        return { ok: true, json: async () => version };
      },
    });
    assert.equal(ready, version);
    assert.equal(request.url, 'http://127.0.0.1:9222/json/version');
    assert.equal(request.options.method, 'GET');
    assert.deepEqual(request.options.headers, { Authorization: 'Bearer tok' });
    assert.equal(request.options.signal instanceof AbortSignal, true);
  });

  it('returns null for non-ready or failing discovery probes', async () => {
    assert.equal(
      await probeBloodCdp({
        port: 9222,
        token: 'tok',
        fetchImpl: async () => ({ ok: false }),
      }),
      null,
    );
    assert.equal(
      await probeBloodCdp({
        port: 9222,
        token: 'tok',
        fetchImpl: async () => {
          throw new Error('connection refused');
        },
      }),
      null,
    );
  });
});

describe('waitForBloodCdp', () => {
  it('returns version metadata once discovery responds', async () => {
    const version = { Browser: 'Chrome/151' };
    const result = await waitForBloodCdp({
      port: 9222,
      token: 'tok',
      timeout: 100,
      intervalMs: 1,
      server: { spawnError: null, exited: false, child: {}, output: () => '' },
      fetchImpl: async () => ({ ok: true, json: async () => version }),
    });
    assert.equal(result, version);
  });

  it('fails clearly with child output when the launcher exits early', async () => {
    await assert.rejects(
      waitForBloodCdp({
        port: 9222,
        token: 'secret-token',
        timeout: 100,
        intervalMs: 1,
        server: {
          spawnError: null,
          exited: true,
          child: { exitCode: 1, signalCode: null },
          output: () => 'native program missing for secret-token',
        },
        fetchImpl: async () => ({ ok: false }),
      }),
      (error) => {
        assert.match(error.message, /exited before CDP discovery was ready \(exit code 1\)/);
        assert.match(error.message, /native program missing/);
        assert.equal(error.message.includes('secret-token'), false);
        assert.match(error.message, /\[redacted\]/);
        return true;
      },
    );
  });

  it('fails clearly when discovery times out', async () => {
    await assert.rejects(
      waitForBloodCdp({
        port: 9222,
        token: 'tok',
        timeout: 5,
        intervalMs: 1,
        server: { spawnError: null, exited: false, child: {}, output: () => '' },
        fetchImpl: async () => ({ ok: false }),
      }),
      /CDP discovery at http:\/\/127\.0\.0\.1:9222\/json\/version was not ready within 5ms/,
    );
  });
});

describe('wrapBloodBrowser', () => {
  it('closes the Playwright connection and stops the child once', async () => {
    let connectionClosed = 0;
    let processStopped = 0;
    const browser = {
      close: async () => {
        connectionClosed += 1;
      },
      isConnected: () => true,
    };
    const wrapped = wrapBloodBrowser(browser, async () => {
      processStopped += 1;
    });
    assert.equal(wrapped, browser);
    await Promise.all([wrapped.close(), wrapped.close()]);
    assert.equal(connectionClosed, 1);
    assert.equal(processStopped, 1);
    assert.equal(wrapped.isConnected(), true);
  });

  it('still stops the child when closing the Playwright connection fails', async () => {
    let processStopped = 0;
    const browser = {
      close: async () => {
        throw new Error('connection already gone');
      },
    };
    const wrapped = wrapBloodBrowser(browser, async () => {
      processStopped += 1;
    });
    await assert.rejects(wrapped.close(), /connection already gone/);
    assert.equal(processStopped, 1);
  });
});
