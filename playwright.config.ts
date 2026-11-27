// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineConfig } from '@playwright/test'

const port = Number(process.env.TUNERBRO_E2E_PORT ?? 4187)
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    viewport: { width: 1440, height: 920 },
    trace: 'retain-on-failure',
  },
  projects: ['chromium', 'firefox', 'webkit'].map(name => ({ name, use: { browserName: name as 'chromium' | 'webkit' | 'firefox' } })),
  webServer: {
    command: 'node tests/e2e/serve.mjs',
    url: 'http://127.0.0.1:' + port + '/pages/tunerbro/index.html',
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
