import * as esbuild from 'esbuild';

const production = process.argv.includes('--production') || process.argv.includes('--minify');
const watch = process.argv.includes('--watch');

const ctx = await esbuild.context({
  entryPoints: [
    { in: 'src/extension.ts', out: 'extension' },
    { in: 'src/cli/bin.ts', out: 'cli' },
  ],
  outdir: 'dist',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  external: ['vscode'],
  sourcemap: !production,
  minify: production,
  metafile: true,
  logLevel: 'info',
});

if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
