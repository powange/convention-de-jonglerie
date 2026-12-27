import { defineConfig, devices } from '@playwright/test'

/**
 * Le parcours de Flowvent (app2), joué contre son IMAGE de production sur une base jetable.
 *
 * Démarrer l'application : `scripts/flowvent-jetable.sh` (mode d'emploi dans son en-tête). Le fichier
 * vit ici, comme les tests unitaires de Flowvent, parce que Playwright n'est installé que dans app1.
 *
 * Aucune reprise : un échec est un échec, jamais un test « instable » qui passe au second essai.
 */
export default defineConfig({
  testDir: './test/e2e/flowvent',
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  outputDir: './test-results/flowvent',
  reporter: process.env.CI
    ? [['list'], ['html', { outputFolder: 'playwright-report/flowvent', open: 'never' }]]
    : 'list',
  use: {
    // Sans borne, un élément introuvable attend la limite du test entier.
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    ...devices['Desktop Chrome'],
    baseURL: process.env.FLOWVENT_URL ?? 'http://localhost:3399',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
