import { readFileSync } from 'node:fs';
import type { Annotation, FactId, Namespace, OperationDeps } from '@kronomind/core';
import { annotateFact } from '@kronomind/graph-rag';

export type AnnotationsCommandDeps = Pick<OperationDeps, 'store' | 'now' | 'newId'> & {
  readonly namespace: Namespace;
  /** Writes one line for the person running the command. */
  readonly write: (line: string) => void;
};

/** The two forms of the annotations command (FL-116). */
export type AnnotationsCommand =
  | {
      readonly kind: 'add_annotation';
      readonly factId: FactId;
      readonly annotationKind: Annotation['kind'];
      /** A file that holds the text of the request, denial, statement or rebuttal. */
      readonly path: string;
    }
  | { readonly kind: 'list_annotations'; readonly factId: FactId };

/**
 * Runs `annotations add` or `annotations list` (FL-116, ADR 0036) and returns the exit code. A
 * person adds an annotation with the trigger `person`, from a file that holds its text; `list`
 * prints one tab-separated line per annotation of a fact, oldest first: when, the kind, the
 * identifier and the text. A person runs it, so it has no caller and reads every fact.
 */
export async function runAnnotationsCommand(
  deps: AnnotationsCommandDeps,
  command: AnnotationsCommand,
): Promise<number> {
  if (command.kind === 'add_annotation') {
    let text: string;
    try {
      text = readFileSync(command.path, 'utf8');
    } catch {
      deps.write(`invalid_input: The file ${command.path} could not be read.`);
      return 1;
    }
    const added = await annotateFact(
      { ...deps, caller: null },
      {
        namespace: deps.namespace,
        trigger: 'person',
        factId: command.factId,
        kind: command.annotationKind,
        text,
      },
    );
    if (!added.ok) {
      deps.write(`${added.error.code}: ${added.error.message}`);
      return 1;
    }
    deps.write(`Annotation ${added.value.annotationId} added to the fact ${command.factId}.`);
    return 0;
  }
  const found = await deps.store.getFact({ namespace: deps.namespace, factId: command.factId, access: null });
  if (!found.ok) {
    deps.write(`${found.error.code}: ${found.error.message}`);
    return 1;
  }
  if (found.value === null) {
    deps.write(`not_found: No fact ${command.factId} in this namespace.`);
    return 1;
  }
  if (found.value.annotations.length === 0) {
    deps.write(`The fact ${command.factId} has no annotations.`);
    return 0;
  }
  for (const { annotation, source } of found.value.annotations) {
    deps.write([annotation.createdAt, annotation.kind, annotation.id, source.content ?? ''].join('\t'));
  }
  return 0;
}
