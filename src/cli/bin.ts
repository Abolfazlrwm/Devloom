import { main } from './cli';

/**
 * Executable entry for the headless CLI (bundled to `dist/cli.js`).
 * Kept separate from `cli.ts` so the unit suite can import the pure
 * command logic without executing anything.
 */
main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    // main() already maps failures to exit code 2; this is a last-resort
    // guard so an unexpected rejection never surfaces as exit code 1
    // ("findings found").
    process.stderr.write(`devloom: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  },
);
