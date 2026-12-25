// Testy E2E całej aplikacji: prawdziwy server.py (Postgres) + Vite, kursy
// i źródła zewnętrzne podstawione w e2e/fixtures.js (wyniki powtarzalne).
//
//   npm run e2e                    — uruchamia serwery sam (albo używa działających)
//   DATABASE_URL=postgresql://…    — baza dla server.py (wymagana)
//
// Pliki *.e2e.js, nie *.spec.js — Vitest zbiera *.spec.js i próbowałby je uruchomić.
import { defineConfig } from '@playwright/test';

const PY = process.env.PYTHON || 'python3';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.js',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    viewport: { width: 1366, height: 900 },
    trace: 'off',
  },
  webServer: [
    {
      command: `${PY} server.py`,
      cwd: '..',
      url: 'http://127.0.0.1:8765/api/health',
      reuseExistingServer: true,
      timeout: 60_000,
      // Każdy test przedstawia się innym X-Forwarded-For — limiter logowania
      // (10 prób / 15 min z adresu) liczy wtedy osobno dla każdego testu.
      env: { ...process.env, TRUSTED_PROXY_COUNT: '1', PORT: '8765',
        // e2e/billing.e2e.js: konto testera płatności i podstawiony Stripe
        BILLING_TESTERS: 'e2e-plan', STRIPE_TEST_KEY: 'sk_test_e2e', STRIPE_API: 'http://127.0.0.1:8799', APP_URL: 'http://localhost:5173',
        // e2e/mailbox.js: podstawiony dostawca poczty
        MAIL_API: 'http://127.0.0.1:8798', MAIL_API_KEY: 'e2e', MAIL_FROM: 'Zyskomierz <konto@example.com>', SELLER: 'Anna Testowa, ul. Próbna 1' },
    },
    { command: 'node e2e/mailbox.js', url: 'http://127.0.0.1:8798/', reuseExistingServer: true },
    {
      command: 'npx vite --port 5173 --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
