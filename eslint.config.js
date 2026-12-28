import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '_import-local/**', '**/*.local/**']),
  {
    files: ['scripts/internal-content-plan.mjs', 'scripts/migrate-internal-content.mjs', 'scripts/internal-content-plan.test.mjs', 'scripts/check-private-artifact.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['scripts/device-number-index.mjs', 'scripts/device-import.mjs', 'scripts/device-import.test.mjs', 'scripts/prepare-device-import-v2.mjs', 'scripts/prepare-device-import-v3.mjs', 'scripts/import-login.mjs', 'scripts/import-login.node-test.mjs', 'scripts/preflight-import-v3.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['scripts/import-login-browser.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['scripts/import-login-server.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
      globals: globals.browser,
    },
  },
])
