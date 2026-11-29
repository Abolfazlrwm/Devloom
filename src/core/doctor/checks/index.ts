import { dependencyChecks } from './dependencies';
import { environmentChecks } from './environment';
import { djangoChecks } from './django';
import { dockerComposeChecks } from './dockerCompose';
import { monorepoChecks } from './monorepo';
import { repoHygieneChecks } from './repoHygiene';
import { tsconfigChecks } from './tsconfig';
import { vcsChecks } from './vcs';
import type { Check } from '../../types';

/**
 * Registry of every doctor check DEVLOOM runs during an analysis.
 * Checks run in declaration order; findings are sorted by severity afterwards.
 */
export const ALL_CHECKS: readonly Check[] = [
  ...dependencyChecks,
  ...environmentChecks,
  ...djangoChecks,
  ...dockerComposeChecks,
  ...tsconfigChecks,
  ...monorepoChecks,
  ...vcsChecks,
  ...repoHygieneChecks,
];
