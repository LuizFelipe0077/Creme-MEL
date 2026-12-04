import { defineConfig } from '@playwright/test'
import { randomBytes } from 'node:crypto'

process.env.CREME_QA_USERNAME ||= 'qa-' + randomBytes(5).toString('hex')
process.env.CREME_QA_PASSWORD ||= randomBytes(32).toString('base64url')
const baseURL = 'http://127.0.0.1:' + (process.env.CREME_QA_PORT || '4174')
const operationsPort = String(Number(process.env.CREME_QA_PORT || 4174) + 1)
const historyPort = String(Number(operationsPort) + 1)
const historyURL = 'http://127.0.0.1:' + historyPort
const schedulePort = String(Number(historyPort) + 1)
const scheduleURL = 'http://127.0.0.1:' + schedulePort
const operationsURL = 'http://127.0.0.1:' + operationsPort
export default defineConfig({
  testDir: './tests',
  workers: 2,
  retries: 0,
  timeout: 45000,
  reporter: 'list',
  use: {
    actionTimeout: 10000,
    baseURL,
    viewport: { width: 1440, height: 960 },
    locale: 'pt-BR',
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined },
  },
  projects: [
    {
      name: 'expediente',
      testMatch: /operacao[\\/]expediente\.spec\.ts/,
      use: { baseURL: scheduleURL },
    },
    { name: 'release', testMatch: '**/release.spec.ts', use: { baseURL: 'http://127.0.0.1:' + (Number(schedulePort) + 1) } },
    { name: 'cardapio', testIgnore: [/operacao[\\/]/, /release\.spec\.ts/] },
    { name: 'historico', testMatch: /operacao[\\/]historico\.spec\.ts/, use: { baseURL: historyURL } },
    { name: 'operacao', testMatch: /operacao[\\/]loja\.spec\.ts/, use: { baseURL: operationsURL } },
  ],
  webServer: [
    { command: 'node scripts/test-server.mjs', url: 'http://127.0.0.1:' + (Number(schedulePort) + 1) + '/api/health',
      env: { CREME_QA_PORT: String(Number(schedulePort) + 1), CREME_QA_OFFLINE: '1', LEASE_SECONDS: '15' }, timeout: 40000 },
    {
      command: 'node scripts/test-server.mjs',
      url: scheduleURL + '/api/health',
      env: { CREME_QA_PORT: schedulePort },
      timeout: 40000,
    },
    {
      command: 'node scripts/test-server.mjs',
      url: historyURL + '/api/health',
      env: { CREME_QA_PORT: historyPort },
      reuseExistingServer: false,
      timeout: 40000,
    },
    {
      command: 'node scripts/test-server.mjs',
      url: baseURL + '/api/health',
      reuseExistingServer: false,
      timeout: 40000,
    },
    {
      command: 'node scripts/test-server.mjs',
      url: operationsURL + '/api/health',
      env: { CREME_QA_PORT: operationsPort },
      reuseExistingServer: false,
      timeout: 40000,
    },
  ],
})
