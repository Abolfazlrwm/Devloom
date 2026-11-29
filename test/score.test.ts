import { describe, expect, it } from 'vitest';
import { computeHealthScore } from '../src/core/doctor/score';
import type { Finding, Severity } from '../src/core/types';

function finding(severity: Severity): Finding {
  return {
    id: `test.${severity}`,
    severity,
    category: 'tooling',
    title: 'test finding',
  };
}

describe('computeHealthScore', () => {
  it('returns a perfect score for clean workspaces', () => {
    const health = computeHealthScore([]);
    expect(health).toEqual({
      score: 100,
      grade: 'A+',
      label: 'Clean bill of health',
    });
  });

  it('penalises errors more than warnings', () => {
    expect(computeHealthScore([finding('error')]).score).toBe(88);
    expect(computeHealthScore([finding('warning')]).score).toBe(95);
    expect(computeHealthScore([finding('info')]).score).toBe(99);
    expect(computeHealthScore([finding('hint')]).score).toBe(100);
  });

  it('scales down to F and never below zero', () => {
    const manyErrors = Array.from({ length: 20 }, () => finding('error'));
    const health = computeHealthScore(manyErrors);
    expect(health.score).toBe(0);
    expect(health.grade).toBe('F');
    expect(health.label).toBe('Critical — fixes required');
  });

  it('grades the bands', () => {
    expect(computeHealthScore([finding('error'), finding('error')]).grade).toBe('B'); // 76
    expect(computeHealthScore(Array.from({ length: 3 }, () => finding('error'))).grade).toBe('C'); // 64
    expect(computeHealthScore(Array.from({ length: 5 }, () => finding('error'))).grade).toBe('D'); // 40
  });

  it('penalises checks that could not run', () => {
    const health = computeHealthScore([finding('error')], 3);
    expect(health.score).toBe(82);
  });

  it('is stable across severity mixes', () => {
    const mixed = [finding('error'), finding('warning'), finding('info'), finding('hint')];
    expect(computeHealthScore(mixed).score).toBe(81);
  });
});
