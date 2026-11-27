import { dependencyChecks } from './dependencies';
import { environmentChecks } from './environment';
import { djangoChecks } from './django';
import type { Check } from '../../types';

/**
 * Registry of every doctor check DEVLOOM runs during an analysis.
 * Checks run in declaration order; findings are sorted by severity afterwards.
 */
export const ALL_CHECKS: readonly Check[] = [
  ...dependencyChecks,
  ...environmentChecks,
  ...djangoChecks,
];
