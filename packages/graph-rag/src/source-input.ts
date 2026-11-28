import type { AccessLabel } from '@kronomind/core';

/** Where new information came from, as a caller gives it. */
export type SourceInput = {
  readonly kind: string;
  readonly locator: string | null;
  readonly version: string | null;
  /** FL-108, ADR 0031: who may read it. Left out, the source is open to every caller of the namespace. */
  readonly accessLabel?: AccessLabel;
};
