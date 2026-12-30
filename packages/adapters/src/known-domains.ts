import type { Domain } from '@kronomind/core';
import { customerSupportDomain } from './customer-support-domain.ts';
import { healthcareDomain } from './healthcare-domain.ts';
import { personalBusinessDomain } from './personal-business-domain.ts';
import { softwareDevelopmentDomain } from './software-development-domain.ts';

/** The domains a server can run under, chosen by name with `KRONOMIND_DOMAIN`. The first is the default. */
export const KNOWN_DOMAINS: readonly [Domain, ...Domain[]] = [
  softwareDevelopmentDomain,
  healthcareDomain,
  customerSupportDomain,
  personalBusinessDomain,
];
