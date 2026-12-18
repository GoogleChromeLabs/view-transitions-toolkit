/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

type BrowserPathConfig = Record<string, string>;
type BrowserPathConfigs = Record<string, BrowserPathConfig>;

const browserPaths: BrowserPathConfigs = {
  // Chromium 140.0.7339.186 (bundled with Playwright 1.55, as chromium-1193)
  // Installed automatically using `npm run pretest:install-chrome-140`
  // This version is picked because it has no support for document.activeViewtransition (but does have Cross-Doc support)
  "chromium-140": {
    darwin: './custom-browsers/chromium-1193/chrome-mac/Chromium.app/Contents/MacOS/Chromium',
    linux: './custom-browsers/chromium-1193/chrome-linux/chrome',
    win32: './custom-browsers/chromium-1193/chrome-win/chrome.exe', // @TODO: Verify path
  },
  // Safari 18.5 (bundled with Playwright 1.53, as webkit-2182)
  // Installed automatically using `npm run pretest:install-webkit-18`
  // This version is picked because it has no support for document.activeViewtransition (but does have Cross-Doc support)
  "webkit-18": {
    darwin: './custom-browsers/webkit-2182/pw_run.sh',
    linux: './custom-browsers/webkit-2182/pw_run.sh',
    win32: './custom-browsers/webkit-2182/webkit-win64/Playwright.exe', // @TODO: Verify path
  },
  // Firefox 146.0.1 (bundled with Playwright 1.58, as firefox-1509)
  // Installed automatically using `npm run pretest:install-firefox-146`
  // This version is picked because it has Same-Doc View Transitions support, but no types or Cross-Doc support
  "firefox-146": {
    darwin: './custom-browsers/firefox-1509/firefox/Nightly.app/Contents/MacOS/firefox',
    linux: './custom-browsers/firefox-1509/firefox/firefox-bin',
    win32: './custom-browsers/firefox-1509/firefox/firefox.exe', // @TODO: Verify path
  },
  // Firefox 142 (bundled with Playwright 1.56, as firefox-1495)
  // Installed automatically using `npm run pretest:install-firefox-142`
  // This version is picked because it has no support any View Transitions
  "firefox-142": {
    darwin: './custom-browsers/firefox-1495/firefox/Nightly.app/Contents/MacOS/firefox',
    linux: './custom-browsers/firefox-1495/firefox/firefox-bin',
    win32: './custom-browsers/firefox-1495/firefox/firefox.exe', // @TODO: Verify path
  },
};


// On macOS 27+, ~/Library/Application Support/Firefox is TCC-protected.
// Playwright's bundled Firefox (< 158) still resolves that directory despite
// `-profile`, causing headless launches to hang at 100% CPU unless the host
// terminal has Full Disk Access (microsoft/playwright#42768).
function getFirefoxLaunchEnv(): Record<string, string> | undefined {
  if (process.platform !== 'darwin') {
    return undefined;
  }

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      env[key] = value;
    }
  }

  if (!env.CFFIXED_USER_HOME) {
    const homeDir = join(tmpdir(), 'view-transitions-toolkit-pw-firefox-home');
    mkdirSync(homeDir, { recursive: true, mode: 0o700 });
    env.CFFIXED_USER_HOME = homeDir;
  }

  return env;
}

const firefoxLaunchEnv = getFirefoxLaunchEnv();

// Older Playwright-bundled browsers (e.g. WebKit 18 from Playwright 1.53, Firefox 146 from Playwright 1.58)
// reject newer optional protocol fields/settings sent by newer Playwright versions.
// Wrapping them with compat-browser-proxy.js transparently strips unknown
// schema properties and stubs unsupported optional settings on the fd 3/4 JSON-RPC pipe.
function getCompatProxyLaunchOptions(
  executablePath: string,
  extraEnv?: Record<string, string>,
): { executablePath: string; env?: Record<string, string> } {
  if (process.platform === 'win32') {
    return {
      executablePath,
      ...(extraEnv && { env: extraEnv }),
    };
  }

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      env[key] = value;
    }
  }
  if (extraEnv) {
    Object.assign(env, extraEnv);
  }
  env.PW_COMPAT_REAL_BIN = executablePath;

  return {
    executablePath: './tests/compat-browser-proxy.js',
    env,
  };
}

export default defineConfig({
  testDir: './tests',
  tsconfig: './tsconfig.json',
  workers: 3,
  fullyParallel: true,
  retries: 3,
  projects: [
    {
      name: 'chromium-161',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox-162',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit-27',
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'chromium-140',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          executablePath: browserPaths['chromium-140'][process.platform],
        },
      },
    },
    {
      name: 'webkit-18',
      use: {
        ...devices['Desktop Safari'],
        launchOptions: getCompatProxyLaunchOptions(
          browserPaths['webkit-18'][process.platform],
        ),
      },
    },
    {
      name: 'firefox-146',
      use: {
        ...devices['Desktop Firefox'],
        launchOptions: getCompatProxyLaunchOptions(
          browserPaths['firefox-146'][process.platform],
          firefoxLaunchEnv,
        ),
      },
    },
  ],
  webServer: {
    command: 'npm run test:serve',
    port: 7357,
    timeout: 120 * 1000,
    reuseExistingServer: !process.env.CI,
  },
});