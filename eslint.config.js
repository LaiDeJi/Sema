import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const tsFiles = ['**/*.{ts,tsx}']

function restrictedImports(message) {
  const paths = [
    'fs',
    'path',
    'os',
    'child_process',
    'crypto',
    'util',
    'events',
    'stream',
    'http',
    'https',
    'net',
    'tls',
    'electron'
  ].map((name) => ({ name, message }))

  return {
    patterns: [{ group: ['node:*'], message }],
    paths
  }
}

export default defineConfig(
  { ignores: ['**/out/**', '**/release/**', '**/dist/**', '.agents/**', '.openchamber/**'] },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node }
  },
  {
    files: tsFiles,
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['vitest.config.ts']
        },
        tsconfigRootDir: import.meta.dirname
      }
    },
    rules: {
      'no-undef': 'off'
    }
  },
  {
    // packages/shared must stay portable: no Node or Electron APIs (see AGENTS.md).
    files: ['packages/shared/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        restrictedImports(
          'packages/shared must stay portable: use only plain TypeScript and zod here.'
        )
      ]
    }
  },
  {
    // The renderer is unprivileged: all privileged work goes through typed IPC.
    files: ['packages/app/src/renderer/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    plugins: { 'react-refresh': reactRefresh },
    rules: {
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
      'no-restricted-imports': [
        'error',
        restrictedImports(
          'The renderer is unprivileged: call the typed IPC API exposed on window.sema instead.'
        )
      ]
    }
  },
  {
    // shadcn/ui components export variants alongside components by design.
    files: ['packages/app/src/renderer/src/components/ui/**/*.{ts,tsx}'],
    rules: { 'react-refresh/only-export-components': 'off' }
  },
  prettier
)
