import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMAND_SPECS } from '../src/core/commands';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  contributes?: {
    walkthroughs?: Array<{
      id: string;
      steps: Array<{
        id: string;
        title: string;
        media?: { markdown?: string };
        completionEvents?: string[];
      }>;
    }>;
    configuration?: {
      properties?: Record<string, { type?: string; default?: unknown }>;
    };
  };
};

const commandIds = new Set<string>(COMMAND_SPECS.map((spec) => spec.id));

describe('welcome walkthrough', () => {
  const walkthrough = pkg.contributes?.walkthroughs?.[0];

  it('declares one walkthrough with ordered steps', () => {
    expect(walkthrough?.id).toBe('devloom.welcome');
    expect(walkthrough?.steps.map((s) => s.id)).toEqual(['run', 'findings', 'score', 'reports']);
  });

  it('ships a markdown file for every step', () => {
    for (const step of walkthrough?.steps ?? []) {
      const file = step.media?.markdown;
      expect(file, `${step.id} media`).toBeDefined();
      expect(existsSync(file as string), `${file} exists`).toBe(true);
    }
  });

  it('only links to commands that actually exist', () => {
    const links: string[] = [];
    for (const step of walkthrough?.steps ?? []) {
      const content = readFileSync(step.media?.markdown as string, 'utf8');
      links.push(...[...content.matchAll(/\]\(command:([a-z.A-Za-z0-9]+)\)/g)].map((m) => m[1]));
    }
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(commandIds.has(link), `unknown command ${link}`).toBe(true);
    }
  });

  it('completes steps through real command events', () => {
    const events = (walkthrough?.steps ?? []).flatMap((s) => s.completionEvents ?? []);
    expect(events).toContain('onCommand:devloom.analyzeWorkspace');
    for (const event of events) {
      expect(event).toMatch(/^onCommand:devloom\.[a-z][a-zA-Z0-9]*$/);
      expect(commandIds.has(event.replace(/^onCommand:/, ''))).toBe(true);
    }
  });
});

describe('status bar setting', () => {
  it('is a boolean enabled by default', () => {
    const setting = pkg.contributes?.configuration?.properties?.['devloom.statusBar.enabled'];
    expect(setting).toMatchObject({ type: 'boolean', default: true });
  });
});
