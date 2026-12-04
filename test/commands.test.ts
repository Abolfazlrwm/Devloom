import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMAND_SPECS } from '../src/core/commands';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  activationEvents?: string[];
  contributes?: {
    commands?: { command: string; title: string }[];
    viewsContainers?: {
      activitybar?: { id: string; title: string; icon: string }[];
    };
    views?: Record<string, { id: string; name: string; icon?: string }[]>;
    viewsWelcome?: { view: string; contents: string }[];
    menus?: Record<string, { command: string; when?: string; group?: string }[]>;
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

  it('declares a dedicated activity bar view without wildcard activation events', () => {
    const containers = pkg.contributes?.viewsContainers?.activitybar ?? [];
    expect(containers.map((c) => c.id)).toEqual(['devloom']);
    expect(containers[0]?.icon).toBe('media/devloom-view.svg');

    const views = pkg.contributes?.views?.devloom ?? [];
    expect(views.map((v) => v.id)).toEqual(['devloom.overview']);

    const activation = pkg.activationEvents ?? [];
    expect(activation).not.toContain('*');
    expect(activation).toContain('onView:devloom.overview');
  });

  it('greets first-time users with a run action and a privacy note', () => {
    const welcome = pkg.contributes?.viewsWelcome ?? [];
    expect(welcome).toHaveLength(1);
    expect(welcome[0]?.view).toBe('devloom.overview');
    expect(welcome[0]?.contents).toContain('command:devloom.analyzeWorkspace');
    expect(welcome[0]?.contents).toContain('never edits files');
  });

  it('puts run and overview actions in the view title navigation group', () => {
    const menu = pkg.contributes?.menus?.['view/title'] ?? [];
    const run = menu.find((m) => m.command === 'devloom.analyzeWorkspace');
    expect(run?.group).toBe('navigation@1');
    const overview = menu.find((m) => m.command === 'devloom.projectOverview');
    expect(overview?.group).toBe('navigation@2');
  });

  it('hides the argument-only openFinding and fixPreview commands from the palette', () => {
    const palette = pkg.contributes?.menus?.commandPalette ?? [];
    const open = palette.find((m) => m.command === 'devloom.openFinding');
    expect(open?.when).toBe('false');
    const preview = palette.find((m) => m.command === 'devloom.fixPreview');
    expect(preview?.when).toBe('false');
  });

  it('wires copy fix into the sidebar item context menu', () => {
    const menu = pkg.contributes?.menus?.['view/item/context'] ?? [];
    const entry = menu.find((m) => m.command === 'devloom.copyFix');
    expect(entry).toBeDefined();
    expect(entry?.when).toContain('devloom.overview');
    expect(entry?.when).toContain('devloom-finding-hasfix');
  });

  it('wires the diff preview into the sidebar for preview-bearing findings', () => {
    const menu = pkg.contributes?.menus?.['view/item/context'] ?? [];
    const entry = menu.find((m) => m.command === 'devloom.fixPreview');
    expect(entry).toBeDefined();
    expect(entry?.when).toContain('devloom-finding-haspreview');
    expect(entry?.group).toBe('inline@2');
  });
});
