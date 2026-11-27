import type { Check } from '../../types';

/**
 * Registry of every doctor check DEVLOOM runs during an analysis.
 *
 * Roadmap steps 9-11 register the dependency, environment and Django checks
 * here; the engine executes them in declaration order.
 */
export const ALL_CHECKS: readonly Check[] = [];
