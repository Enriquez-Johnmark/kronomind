import {
  type OperationDeps,
  type RecordAnnotationInput,
  recordAnnotation,
  type Result,
} from '@kronomind/core';
import { checkForSecrets } from './check-for-secrets.ts';

/**
 * Links an annotation to a fact for a person or a caller (FL-116, ADR 0036): refuses a text that
 * holds a secret, then records it in order with `recordAnnotation`. A caller annotates only a
 * fact it may read. Changes no fact.
 */
export async function annotateFact(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: RecordAnnotationInput,
): Promise<Result<{ readonly annotationId: string }>> {
  const secrets = checkForSecrets([{ name: 'text', value: input.text }]);
  if (!secrets.ok) return secrets;
  return recordAnnotation(deps, input);
}
