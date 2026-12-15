import { describe, expect, it } from 'vitest';
import { diffLines } from '../src/core/report/diff';

describe('diffLines', () => {
  it('reports no change for identical inputs', () => {
    const result = diffLines('a\nb\nc\n', 'a\nb\nc\n');
    expect(result.changed).toBe(false);
    expect(result.text).toBe('');
  });

  it('renders a file creation as -0,0 with only additions', () => {
    const result = diffLines('', 'node_modules/\n.env\n', { label: '.gitignore' });
    expect(result.changed).toBe(true);
    expect(result.text).toBe(
      [
        '--- a/.gitignore',
        '+++ b/.gitignore',
        '@@ -0,0 +1,2 @@',
        '+node_modules/',
        '+.env',
        '',
      ].join('\n'),
    );
  });

  it('renders a file deletion with only removals', () => {
    const result = diffLines('x\ny\n', '');
    expect(result.changed).toBe(true);
    expect(result.text).toContain('@@ -1,2 +0,0 @@');
    expect(result.text).toContain('-x');
    expect(result.text).toContain('-y');
    expect(
      result.text.split('\n').some((line) => line.startsWith('+') && !line.startsWith('+++')),
    ).toBe(false);
  });

  it('appends lines and keeps context around the hunk (GNU verified)', () => {
    const before = ['alpha', 'beta', 'gamma', 'delta'].join('\n') + '\n';
    const after = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].join('\n') + '\n';
    const result = diffLines(before, after);
    expect(result.text).toBe(
      [
        '--- a/file',
        '+++ b/file',
        '@@ -2,3 +2,4 @@',
        ' beta',
        ' gamma',
        ' delta',
        '+epsilon',
        '',
      ].join('\n'),
    );
  });

  it('marks missing trailing newlines like GNU diff', () => {
    // The old file's last line has no newline; the new one does. GNU treats
    // these as a replace of the last line plus an addition.
    const result = diffLines('a\nb', 'a\nb\nc');
    expect(result.text).toBe(
      [
        '--- a/file',
        '+++ b/file',
        '@@ -1,2 +1,3 @@',
        ' a',
        '-b',
        '\\ No newline at end of file',
        '+b',
        '+c',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
  });

  it('inserts in the middle with GNU hunk boundaries', () => {
    const before = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'].join('\n') + '\n';
    const after = ['1', '2', '3', '4', '5', 'x', '6', '7', '8', '9', '10'].join('\n') + '\n';
    const result = diffLines(before, after);
    expect(result.text).toBe(
      [
        '--- a/file',
        '+++ b/file',
        '@@ -3,6 +3,7 @@',
        ' 3',
        ' 4',
        ' 5',
        '+x',
        ' 6',
        ' 7',
        ' 8',
        '',
      ].join('\n'),
    );
  });

  it('splits distant changes into separate hunks (GNU verified)', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line${i + 1}`).join('\n') + '\n';
    const afterLines = before.split('\n').filter(Boolean);
    afterLines[0] = 'LINE1';
    afterLines[19] = 'LINE20';
    const after = afterLines.join('\n') + '\n';
    const result = diffLines(before, after);
    const hunkHeaders = result.text.split('\n').filter((l) => l.startsWith('@@'));
    expect(hunkHeaders).toEqual(['@@ -1,4 +1,4 @@', '@@ -17,4 +17,4 @@']);
  });

  it('replaces a middle line with a del+add pair', () => {
    const result = diffLines('a\nb\nc\n', 'a\nB\nc\n');
    expect(result.text).toContain('-b');
    expect(result.text).toContain('+B');
    expect(result.text.split('\n').filter((l) => l.startsWith('@@'))).toHaveLength(1);
  });

  it('falls back to a coarse block for huge inputs', () => {
    const n = 1400;
    const before = Array.from({ length: n }, (_, i) => `old ${i}`).join('\n') + '\n';
    const after = Array.from({ length: n }, (_, i) => `new ${i}`).join('\n') + '\n';
    const result = diffLines(before, after);
    expect(result.changed).toBe(true);
    expect(result.text).toContain('@@ -1,');
    expect(result.text).toContain('-old 0');
    expect(result.text).toContain('+new 0');
  });

  it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects an invalid context (%s) instead of silently omitting a change',
    (context) => {
      expect(() => diffLines('first\nold\nlast\n', 'first\nnew\nlast\n', { context })).toThrow(
        RangeError,
      );
    },
  );

  it('retains every change and no surrounding lines with zero context', () => {
    const result = diffLines('first\nold\nlast\n', 'first\nnew\nlast\n', { context: 0 });
    expect(result.text).toContain('@@ -2,1 +2,1 @@\n-old\n+new\n');
    expect(result.text).not.toContain(' first\n');
    expect(result.text).not.toContain(' last\n');
  });

  it('uses the label option in the headers', () => {
    const result = diffLines('a\n', 'b\n', { label: 'config/app.yml' });
    expect(result.text).toContain('--- a/config/app.yml');
    expect(result.text).toContain('+++ b/config/app.yml');
  });

  it('handles changing a file that has no trailing newline', () => {
    const result = diffLines('a\nb', 'a\nB');
    expect(result.text).toContain('-b');
    expect(result.text).toContain('+B');
    expect(result.text.match(/No newline/g)).toHaveLength(2);
  });
});
