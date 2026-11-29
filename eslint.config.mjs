import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      '*.vsix',
      'media/**',
      'test/fixtures/**',
      'test/integration/out/**',
      // The real VS Code downloaded by the integration test runner for
      // local `pnpm test:vsix` runs — 1+ GB of third-party files that
      // ship their own configs.
      '.vscode-test/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'vscode',
              message:
                'src/core must stay free of VS Code APIs. VS Code-specific code belongs in src/vscode.',
            },
            {
              name: 'node:fs',
              message:
                'src/core must access the filesystem only through the FileReader abstraction.',
            },
            {
              name: 'fs',
              message:
                'src/core must access the filesystem only through the FileReader abstraction.',
            },
            {
              name: 'node:path',
              message:
                'src/core works with POSIX-style relative paths only; do not import node:path.',
            },
            {
              name: 'path',
              message: 'src/core works with POSIX-style relative paths only; do not import path.',
            },
            {
              name: 'node:os',
              message: 'src/core must stay platform-neutral.',
            },
            {
              name: 'node:child_process',
              message: 'Devloom never executes shell commands.',
            },
            {
              name: 'child_process',
              message: 'Devloom never executes shell commands.',
            },
          ],
        },
      ],
    },
  },
);
