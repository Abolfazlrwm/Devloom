import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMAND_SPECS } from '../src/core/commands';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  activationEvents?: string[];
  contributes?: {
    commands?: { command: string; title: string }[];
    views?: Record<string, { id: string; name: string }[]>;
    menus?: Record<string, { command: string; when?: string }[]>;
  };
};

describe('COMMAND_SPECS registry', () => {
  it('uses devloom ids with Devloom titles', () => {
    for (const spec of COMMAND_SPECS) {
      expect(spec.id).toMatch(/^devloom\.[a-z][a-zA-Z0-9]*$/);
      expect(spec.title).toMatch(/^Devloom: [A-Z]/);
    }
  });

  it('has unique ids', () => {
    const ids = COMMAND_SPECS.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('matches package.json contributes.commands and activationEvents', () => {
    const contributed = pkg.contributes?.commands ?? [];
    expect(contributed.map((c) => c.command)).toEqual(COMMAND_SPECS.map((s) => s.id));
    expect(contributed.map((c) => c.title)).toEqual(COMMAND_SPECS.map((s) => s.title));
    expect(pkg.activationEvents ?? []).toEqual([
      'onView:devloom.overview',
      ...COMMAND_SPECS.map((s) => `onCommand:${s.id}`),
    ]);
  });

  it('declares a sidebar view without wildcard activation events', () => {
    const explorerViews = pkg.contributes?.views?.explorer ?? [];
    expect(explorerViews.map((v) => v.id)).toEqual(['devloom.overview']);
    const activation = pkg.activationEvents ?? [];
    expect(activation).not.toContain('*');
    expect(activation).toContain('onView:devloom.overview');
  });

  it('wires copy fix into the sidebar item context menu', () => {
    const menu = pkg.contributes?.menus?.['view/item/context'] ?? [];
    const entry = menu.find((m) => m.command === 'devloom.copyFix');
    expect(entry).toBeDefined();
    expect(entry?.when).toContain('devloom.overview');
    expect(entry?.when).toContain('devloom-finding-hasfix');
  });
});
