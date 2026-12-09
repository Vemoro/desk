import { defineConfig,devices } from '@playwright/test';

const externalURL=process.env.DESK_E2E_URL;
const runBuilt=process.env.DESK_E2E_BUILT === '1';
const port='4173';
const baseURL=externalURL ?? `http://localhost:${port}`;
const screenshotSpec='**/screenshots.spec.ts';
const runtimeImageSpec='**/runtime-image.spec.ts';

export default defineConfig({
  testDir:'./e2e',
  use:{baseURL,locale:'de-DE',timezoneId:'Europe/Berlin',trace:'retain-on-failure'},
  workers:1,
  webServer: externalURL ? undefined : {
    command:runBuilt ? 'bun run start' : `bun run dev --port ${port} --strictPort`,
    url:runBuilt ? `http://127.0.0.1:${port}/api/v1/ready` : baseURL,
    env:{DESK_ORIGIN:baseURL,...(runBuilt ? {NITRO_HOST:'127.0.0.1',NITRO_PORT:port} : {})},
    reuseExistingServer:!runBuilt && !process.env.CI,
  },
  projects:[
    {
      name:'core',
      testMatch:'**/*.spec.ts',
      testIgnore:[screenshotSpec,runtimeImageSpec],
      use:{...devices['Desktop Chrome']},
    },
    {name:'screenshots',testMatch:screenshotSpec,use:{...devices['Desktop Chrome']}},
    {name:'runtime-image',testMatch:runtimeImageSpec,outputDir:'test-results/runtime-image',use:{...devices['Desktop Chrome'],trace:'off'}},
  ],
});
