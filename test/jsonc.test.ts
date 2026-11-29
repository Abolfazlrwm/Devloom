import { describe, expect, it } from 'vitest';
import { parseJsonc } from '../src/core/doctor/jsonc';

describe('parseJsonc', () => {
  it('parses plain JSON', () => {
    const { value, error } = parseJsonc('{"strict": true}');
    expect(error).toBeUndefined();
    expect(value).toEqual({ strict: true });
  });

  it('strips line comments', () => {
    const { value } = parseJsonc('{\n  // safety first\n  "strict": true\n}');
    expect(value).toEqual({ strict: true });
  });

  it('strips block comments', () => {
    const { value } = parseJsonc('{\n  /* safety\n     first */\n  "strict": true\n}');
    expect(value).toEqual({ strict: true });
  });

  it('keeps comment markers inside strings', () => {
    const { value } = parseJsonc('{"note": "http://x // not a comment"}');
    expect(value).toEqual({ note: 'http://x // not a comment' });
  });

  it('tolerates trailing commas', () => {
    const { value } = parseJsonc('{"compilerOptions": {"strict": true,},}');
    expect(value).toEqual({ compilerOptions: { strict: true } });
  });

  it('reports a parse error for broken files', () => {
    const { value, error } = parseJsonc('{"strict": ');
    expect(value).toBeUndefined();
    expect(error).toBeTruthy();
  });

  it('handles escaped quotes inside strings', () => {
    const { value } = parseJsonc('{"a": "say \\"hi\\" // still not a comment"}');
    expect(value).toEqual({ a: 'say "hi" // still not a comment' });
  });
});
