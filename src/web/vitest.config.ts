import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';

// Node.js worker_threads ignore runtime process.env.TZ mutations; keep tests
// that switch TZ in forked child processes while running the rest on threads.
const timezoneForkTests = [
  'src/features/federation/__tests__/deviceMapServerTimes.test.ts',
  'src/features/data-sync/__tests__/dataSyncServerTimes.test.ts',
  'src/components/SourceAvailability/__tests__/serverTime.test.tsx',
  'src/pages/resource-profile/__tests__/processing.test.tsx',
];

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'threads',
          pool: 'threads',
          include: ['src/**/*.{test,spec}.{ts,tsx}'],
          exclude: timezoneForkTests,
        },
      },
      {
        extends: true,
        test: {
          name: 'tz-forks',
          pool: 'forks',
          include: timezoneForkTests,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.d.ts',
        'src/test/**',
        'src/sdk/**',
      ],
    },
  },
});
