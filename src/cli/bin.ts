import { main } from './cli';

/**
 * Executable entry for the headless CLI (bundled to `dist/cli.js`).
 * Kept separate from `cli.ts` so the unit suite can import the pure
 * command logic without executing anything.
 */
void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
