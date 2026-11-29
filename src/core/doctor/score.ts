import type { Finding, Severity } from '../types';

/**
 * Workspace health scoring.
 *
 * A single 0–100 number distilled from the findings of an analysis run,
 * intended for the status bar, the overview page and the exported reports.
 * The formula is deliberately transparent (weighted severity penalties) so
 * users can reason about why a score dropped.
 */

export type HealthGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface HealthScore {
  /** 0–100; 100 means a workspace with zero findings and no failed checks. */
  score: number;
  grade: HealthGrade;
  /** One-line human verdict for the grade, e.g. "Clean bill of health". */
  label: string;
}

const PENALTY: Record<Severity, number> = {
  error: 12,
  warning: 5,
  info: 1.5,
  hint: 0.5,
};

const GRADES: Array<{ min: number; grade: HealthGrade; label: string }> = [
  { min: 100, grade: 'A+', label: 'Clean bill of health' },
  { min: 90, grade: 'A', label: 'Excellent — minor polish left' },
  { min: 75, grade: 'B', label: 'Good — a few fixes worth making' },
  { min: 60, grade: 'C', label: 'Needs attention' },
  { min: 40, grade: 'D', label: 'At risk — several problems' },
  { min: 0, grade: 'F', label: 'Critical — fixes required' },
];

/** Penalty applied per check that itself failed (crashed, not findings). */
const FAILED_CHECK_PENALTY = 2;

export function computeHealthScore(findings: readonly Finding[], failedChecks = 0): HealthScore {
  let penalty = failedChecks * FAILED_CHECK_PENALTY;
  for (const finding of findings) penalty += PENALTY[finding.severity];
  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const entry = GRADES.find((g) => score >= g.min) ?? GRADES[GRADES.length - 1];
  return { score, grade: entry.grade, label: entry.label };
}
