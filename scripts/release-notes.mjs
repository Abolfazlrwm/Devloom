#!/usr/bin/env node
/**
 * Prints the CHANGELOG.md section of a release, for the GitHub Release body.
 *
 *   node scripts/release-notes.mjs v0.11.0 > RELEASE_NOTES.md
 *
 * Also guards the release: exits non-zero when the tag does not match the
 * package.json version or when CHANGELOG.md has no entry for it, so a tag
 * pushed by mistake never publishes a release without notes.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root =
  process.env.DEVLOOM_RELEASE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  process.stderr.write(`release-notes: ${message}\n`);
  process.exit(1);
}

const tag = process.argv[2];
if (tag === undefined || !/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) {
  fail('usage: release-notes.mjs vMAJOR.MINOR.PATCH');
}
const version = tag.slice(1);

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (pkg.version !== version) {
  fail(`tag ${tag} does not match package.json version ${pkg.version}`);
}

const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');
const lines = changelog.split('\n');
const escaped = version.replace(/\./g, '\\.');
const heading = new RegExp(`^## \\[${escaped}\\](?:\\s|$)`);
const start = lines.findIndex((line) => heading.test(line));
if (start < 0) fail(`CHANGELOG.md has no "## [${version}]" section`);

let end = lines.length;
for (let i = start + 1; i < lines.length; i += 1) {
  // The next release heading, or the link-reference block at the bottom.
  if (/^## \[/.test(lines[i]) || /^\[[^\]]+\]:\s/.test(lines[i])) {
    end = i;
    break;
  }
}

const body = lines
  .slice(start + 1, end)
  .join('\n')
  .trim();
if (body === '') fail(`the ${version} section of CHANGELOG.md is empty`);
process.stdout.write(`${body}\n`);
