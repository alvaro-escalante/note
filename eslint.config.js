import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-mobile/**',
      'apps/mobile/android/**',
      '**/coverage/**',
      '**/drizzle/**',
      'eslint.config.js',
      // Old Claude Code worktrees (excluded from git).
      '.claude/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      // An arrow whose body is only a return uses a concise body: () => (...).
      'arrow-body-style': ['error', 'as-needed'],
      // Sonar S3358.
      'no-nested-ternary': 'error',
      // Sonar S4624.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TemplateLiteral TemplateLiteral',
          message: 'Refactor this code to not use nested template literals.',
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.*',
      'apps/web/src/data/**/*.ts',
      'apps/web/src/features/attachments/{service,transport}.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/sync-transport*',
                '**/attachments/transport*',
                './transport*',
                'tus-js-client',
                'tus-js-client/**',
              ],
              message: 'Use the local repository or attachment service.',
            },
            {
              group: ['**/repository*'],
              importNames: ['ApiRepository'],
              message: 'UI must use the local repository.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'UI must not make network requests.' },
      ],
      'no-restricted-properties': [
        'error',
        ...['globalThis', 'window', 'self'].map((object) => ({
          object,
          property: 'fetch',
          message: 'UI must not make network requests.',
        })),
      ],
    },
  },
);
