import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The e2e files share one database and each cleans up its test users, so they must not
    // run at the same time (one file would delete the other's users mid-test)
    fileParallelism: false,
  },
})
