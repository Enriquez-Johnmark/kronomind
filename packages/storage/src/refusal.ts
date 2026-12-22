// The refusal a commit throws inside its transaction to roll it back, then returns as its result.
// The class and the function that throws it are one thing, so they share this file.
import { err, type Failure } from '@kronomind/core';

/** A refusal of one change. Thrown inside the transaction to roll it back, then returned. */
export class Refusal extends Error {
  readonly failure: Failure;
  constructor(failure: Failure) {
    super(failure.error.message);
    this.failure = failure;
  }
}

/** Refuses a change: throws inside the transaction, which rolls it back. */
export function refuse(...args: Parameters<typeof err>): never {
  throw new Refusal(err(...args));
}
