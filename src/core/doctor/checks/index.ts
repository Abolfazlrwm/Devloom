import { dependencyChecks } from './dependencies';
import { environmentChecks } from './environment';
import { djangoChecks } from './django';
import { dockerComposeChecks } from './dockerCompose';
import { containerChecks } from './container';
import { tsconfigChecks } from './tsconfig';
import { monorepoChecks } from './monorepo';
import { vcsChecks } from './vcs';
import { ciChecks } from './ci';
import { repoHygieneChecks } from './repoHygiene';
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
  ...containerChecks,
  ...tsconfigChecks,
  ...monorepoChecks,
  ...vcsChecks,
  ...ciChecks,
  ...repoHygieneChecks,
];
