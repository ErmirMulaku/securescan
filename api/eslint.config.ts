import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'
import pluginVitest from '@vitest/eslint-plugin'
import pluginOxlint from 'eslint-plugin-oxlint'
import skipFormatting from 'eslint-config-prettier/flat'

// Same layers as web/eslint.config.ts, minus the Vue and Playwright parts
export default defineConfig(
  {
    name: 'app/files-to-lint',
    files: ['**/*.{ts,mts}'],
  },

  globalIgnores(['**/dist/**', '**/coverage/**', 'src/generated/**']),

  tseslint.configs.recommended,

  {
    ...pluginVitest.configs.recommended,
    files: ['src/**/*.spec.ts', 'test/**/*.e2e-spec.ts'],
  },

  ...pluginOxlint.buildFromOxlintConfigFile('.oxlintrc.json'),

  skipFormatting,
)
