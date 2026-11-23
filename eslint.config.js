import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/drizzle/**',
      'eslint.config.js',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['apps/web/src/**/*.tsx', 'apps/web/src/editor/**/*.ts'],
    ignores: ['**/*.test.*'],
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
    },
  },
);
