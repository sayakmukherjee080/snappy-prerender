import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);

const BLOOD_HOST = '127.0.0.1';
const BLOOD_PACKAGE = '@context-dot-dev/blood-browser';
const BLOOD_LAUNCHER_SPECIFIER = `${BLOOD_PACKAGE}/launcher.cjs`;
const BLOOD_TOKEN_BYTES = 32;
const BLOOD_POLL_INTERVAL_MS = 100;
const BLOOD_DISCOVERY_TIMEOUT_MS = 1000;
const BLOOD_STOP_TIMEOUT_MS = 2000;
const BLOOD_OUTPUT_LIMIT = 8192;

// Resolves the package's bin launcher using Node's module resolution for this installation.
function defaultResolveLauncher() {
  return require.resolve(BLOOD_LAUNCHER_SPECIFIER);
}

/**
 * Locates the installed Blood Browser launcher, failing with an actionable message
 * when the optional native program or its package is missing.
 */
export function resolveBloodLauncher({
  resolve = defaultResolveLauncher,
  exists = fs.existsSync,
} = {}) {
  let launcher;
  try {
    launcher = resolve(BLOOD_LAUNCHER_SPECIFIER);
  } catch (error) {
    const detail = error?.code ?? error?.message ?? String(error);
    throw new Error(
      `Blood Browser is unavailable: could not resolve ${BLOOD_LAUNCHER_SPECIFIER} (${detail}). Install ${BLOOD_PACKAGE} or choose another browser with browser: 'auto'.`,
    );
  }
  if (!launcher || !exists(launcher)) {
    throw new Error(
      `Blood Browser is unavailable: launcher not found at ${launcher || BLOOD_LAUNCHER_SPECIFIER}. Reinstall ${BLOOD_PACKAGE} or choose another browser with browser: 'auto'.`,
    );
  }
  return launcher;
}

/**
 * Allocates an ephemeral loopback port for the Blood Browser CDP listener.
 */
export function allocateFreePort(host = BLOOD_HOST) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address !== 'object') {
        server.close();
        reject(new Error('Could not allocate a free loopback port for Blood Browser'));
        return;
      }
      const port = address.port;
      server.close((error) => {
        if (error) reject(error);
        else resolve(port);
      });
    });
  });
}

/**
 * Builds the Blood Browser serve invocation for a loopback CDP listener on a
 * freshly allocated port. The bearer token is intentionally never included here.
 */
export function bloodServeArgs(port) {
  return [
    'serve',
    '--cdp',
    '--host',
    BLOOD_HOST,
    '--port',
    String(port),
    '--no-first-page',
    '--allow-private-networks',
  ];
}

/**
 * Creates the per-run bearer token passed to Blood Browser through its child
 * environment, keeping it out of CLI arguments and logs.
 */
export function createBearerToken(randomBytes = crypto.randomBytes) {
  return randomBytes(BLOOD_TOKEN_BYTES).toString('hex');
}

/**
 * Builds the Node command, arguments and environment used to spawn the launcher,
 * placing the bearer token only in the child environment.
 */
export function bloodLaunchSpec({
  launcher,
  port,
  token,
  execPath = process.execPath,
  env = process.env,
}) {
  return {
    command: execPath,
    args: [launcher, ...bloodServeArgs(port)],
    env: { ...env, BLOOD_BROWSER_TOKEN: token },
  };
}

/**
 * Returns the loopback CDP endpoint origin for a Blood Browser port.
 */
export function bloodEndpoint(port) {
  return `http://${BLOOD_HOST}:${port}`;
}

/**
 * Returns the authenticated CDP discovery URL polled before connecting Playwright.
 */
export function bloodDiscoveryUrl(port) {
  return `${bloodEndpoint(port)}/json/version`;
}

/**
 * Builds the Authorization header used for CDP discovery and Playwright's connection.
 */
export function bloodAuthHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

/**
 * Performs one authenticated CDP discovery probe, returning version metadata when
 * the listener is ready or null while startup is still in progress.
 */
export async function probeBloodCdp({
  port,
  token,
  fetchImpl = fetch,
  timeoutMs = BLOOD_DISCOVERY_TIMEOUT_MS,
}) {
  try {
    const response = await fetchImpl(bloodDiscoveryUrl(port), {
      method: 'GET',
      headers: bloodAuthHeaders(token),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const version = await response.json();
    return version && typeof version === 'object' ? version : null;
  } catch {
    // Connection refusals and aborted probes are expected until the server is listening.
    return null;
  }
}

// Waits between polling attempts without keeping the event loop alive unnecessarily.
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Formats a startup failure with the child's captured output and any token redacted.
function bloodStartupError(reason, server, token) {
  const output = redactToken(server.output().trim(), token);
  const lines = output
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(-5);
  const details = lines.length > 0 ? `\n${lines.join('\n')}` : '';
  return new Error(`Blood Browser failed to start: ${reason}${details}`);
}

/**
 * Polls Blood Browser's CDP discovery endpoint until it responds, the child exits,
 * or the configured timeout expires.
 */
export async function waitForBloodCdp({
  port,
  token,
  timeout,
  server,
  fetchImpl = fetch,
  intervalMs = BLOOD_POLL_INTERVAL_MS,
}) {
  const deadline = Date.now() + timeout;
  const failIfStopped = () => {
    if (server.spawnError) {
      throw new Error(
        `Blood Browser failed to start: could not spawn launcher: ${redactToken(server.spawnError.message, token)}`,
      );
    }
    if (server.exited) {
      const status = server.child.signalCode
        ? `signal ${server.child.signalCode}`
        : `exit code ${server.child.exitCode}`;
      throw bloodStartupError(
        `launcher exited before CDP discovery was ready (${status})`,
        server,
        token,
      );
    }
  };

  while (Date.now() < deadline) {
    failIfStopped();
    const remaining = Math.max(1, deadline - Date.now());
    const version = await probeBloodCdp({
      port,
      token,
      fetchImpl,
      timeoutMs: Math.min(BLOOD_DISCOVERY_TIMEOUT_MS, remaining),
    });
    if (version) return version;
    failIfStopped();
    const waitMs = Math.min(intervalMs, deadline - Date.now());
    if (waitMs > 0) await delay(waitMs);
  }
  failIfStopped();
  throw bloodStartupError(
    `CDP discovery at ${bloodDiscoveryUrl(port)} was not ready within ${timeout}ms`,
    server,
    token,
  );
}

// Captures early child output for startup diagnostics without exposing the token.
function startBloodServer({ launcher, port, token }) {
  const spec = bloodLaunchSpec({ launcher, port, token });
  const child = spawn(spec.command, spec.args, {
    env: spec.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let spawnError = null;
  const capture = (chunk) => {
    output = `${output}${String(chunk)}`.slice(-BLOOD_OUTPUT_LIMIT);
  };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  child.on('error', (error) => {
    spawnError = error;
  });
  let stopPromise = null;
  return {
    child,
    get spawnError() {
      return spawnError;
    },
    get exited() {
      return child.exitCode !== null || child.signalCode !== null;
    },
    output: () => output,
    stop() {
      if (!stopPromise) stopPromise = terminateChild(child);
      return stopPromise;
    },
  };
}

// Sends SIGTERM and escalates to SIGKILL so a closed or failed launch leaves no orphan.
function terminateChild(child) {
  if (!child || child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let forceTimer = null;
    const finish = () => {
      if (forceTimer) clearTimeout(forceTimer);
      child.removeListener('exit', finish);
      child.removeListener('error', finish);
      resolve();
    };
    child.once('exit', finish);
    child.once('error', finish);
    forceTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          finish();
        }
      }
    }, BLOOD_STOP_TIMEOUT_MS);
    try {
      child.kill('SIGTERM');
    } catch {
      finish();
    }
  });
}

// Removes the bearer token from text that may be surfaced in logs or errors.
function redactToken(value, token) {
  if (!token) return value;
  return String(value).split(token).join('[redacted]');
}

// Ensures a startup error never exposes the bearer token in its message.
function sanitizeError(error, token) {
  if (error && typeof error.message === 'string' && token) {
    error.message = redactToken(error.message, token);
  }
  return error;
}

/**
 * Wraps a connected Playwright browser so close() tears down both the CDP
 * connection and the Blood Browser child process, idempotently and on failure.
 */
export function wrapBloodBrowser(browser, stop) {
  const closeConnection = browser.close.bind(browser);
  let closing = null;
  browser.close = () => {
    if (!closing) {
      closing = (async () => {
        const errors = [];
        try {
          await closeConnection();
        } catch (error) {
          errors.push(error);
        }
        try {
          await stop();
        } catch (error) {
          errors.push(error);
        }
        if (errors.length === 1) throw errors[0];
        if (errors.length > 1) {
          throw new AggregateError(errors, 'Failed to close Blood Browser connection and process');
        }
      })();
    }
    return closing;
  };
  return browser;
}

/**
 * Starts Blood Browser with a random loopback CDP port and bearer token, waits for
 * discovery, connects Playwright over CDP and returns a browser that owns both
 * connections' cleanup. Any startup failure stops the child process before throwing.
 */
export async function launchBloodBrowser(config) {
  const launcher = resolveBloodLauncher();
  const port = await allocateFreePort();
  const token = createBearerToken();
  const server = startBloodServer({ launcher, port, token });
  try {
    await waitForBloodCdp({
      port,
      token,
      timeout: config.timeout,
      server,
    });
    const browser = await chromium.connectOverCDP(bloodEndpoint(port), {
      headers: bloodAuthHeaders(token),
      isLocal: true,
      timeout: config.timeout,
    });
    return wrapBloodBrowser(browser, () => server.stop());
  } catch (error) {
    await server.stop();
    throw sanitizeError(error, token);
  }
}
