import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary', 'html'],
      // The unit suite covers the framework-free core and the CLI. The VS
      // Code layer (src/vscode, src/extension.ts) needs a real editor and is
      // exercised end-to-end by `pnpm test:vsix`; bin.ts is a 3-line entry.
      include: ['src/core/**/*.ts', 'src/cli/**/*.ts'],
      exclude: ['src/cli/bin.ts'],
      // Floors just under the measured values (lines 97.7, statements 93.7,
      // functions 97.9, branches 83.7) so regressions fail CI.
      thresholds: {
        lines: 95,
        statements: 92,
        functions: 95,
        branches: 82,
      },
    },
  },
});
