import { randomBytes } from 'node:crypto';
import { type CallerToken, digestToken, type Namespace, type OperationDeps } from '@kronomind/core';

export type CallersCommandDeps = Pick<OperationDeps, 'store' | 'now' | 'newId'> & {
  readonly namespace: Namespace;
  /** Writes one line for the person running the command. */
  readonly write: (line: string) => void;
};

/** The five forms of the callers command (FL-106). */
export type CallersCommand =
  | {
      readonly kind: 'add_caller';
      readonly name: string;
      readonly accessLabels: readonly string[];
      readonly canApprove: boolean;
    }
  | { readonly kind: 'add_caller_token'; readonly callerId: string }
  | { readonly kind: 'revoke_caller'; readonly callerId: string }
  | { readonly kind: 'revoke_caller_token'; readonly tokenId: string }
  | { readonly kind: 'list_callers' };

/** ADR 0030: 32 random bytes, base64url, with a prefix that the secret check and scanners know. */
function issueToken(): string {
  return `kmt_${randomBytes(32).toString('base64url')}`;
}

/** A new token for a caller: the token to print once, and the record that keeps only its digest. */
async function makeToken(
  deps: CallersCommandDeps,
  callerId: string,
): Promise<{ readonly token: string; readonly record: CallerToken }> {
  const token = issueToken();
  return {
    token,
    record: {
      id: deps.newId(),
      callerId,
      namespace: deps.namespace,
      digest: await digestToken(token),
      createdAt: deps.now(),
      revokedAt: null,
    },
  };
}

function printToken(deps: CallersCommandDeps, token: string): void {
  deps.write(`Token, shown once and never stored: ${token}`);
}

/**
 * Runs the callers command of FL-106 and returns the exit code. A person creates a caller in
 * the configured namespace and gets its token once, issues another token, revokes a caller or
 * a token, or lists the callers. No form prints a token again, or a digest. It holds no rule
 * about facts: each form is one store call.
 */
export async function runCallersCommand(deps: CallersCommandDeps, command: CallersCommand): Promise<number> {
  const fail = (error: { readonly code: string; readonly message: string }): number => {
    deps.write(`${error.code}: ${error.message}`);
    return 1;
  };
  switch (command.kind) {
    case 'add_caller': {
      const callerId = deps.newId();
      const { token, record } = await makeToken(deps, callerId);
      const created = await deps.store.createCaller({
        caller: {
          id: callerId,
          namespace: deps.namespace,
          name: command.name,
          accessLabels: command.accessLabels,
          canApprove: command.canApprove,
          createdAt: deps.now(),
          revokedAt: null,
        },
        token: record,
      });
      if (!created.ok) return fail(created.error);
      deps.write(`Caller ${callerId} created in ${deps.namespace}.`);
      printToken(deps, token);
      return 0;
    }
    case 'add_caller_token': {
      const { token, record } = await makeToken(deps, command.callerId);
      const added = await deps.store.addCallerToken(record);
      if (!added.ok) return fail(added.error);
      deps.write(`Token ${record.id} added to caller ${command.callerId}.`);
      printToken(deps, token);
      return 0;
    }
    case 'revoke_caller': {
      const revoked = await deps.store.revokeCaller({
        namespace: deps.namespace,
        callerId: command.callerId,
        revokedAt: deps.now(),
      });
      if (!revoked.ok) return fail(revoked.error);
      deps.write(`Caller ${command.callerId} revoked.`);
      return 0;
    }
    case 'revoke_caller_token': {
      const revoked = await deps.store.revokeCallerToken({
        namespace: deps.namespace,
        tokenId: command.tokenId,
        revokedAt: deps.now(),
      });
      if (!revoked.ok) return fail(revoked.error);
      deps.write(`Token ${command.tokenId} revoked.`);
      return 0;
    }
    case 'list_callers': {
      const listed = await deps.store.listCallers({ namespace: deps.namespace });
      if (!listed.ok) return fail(listed.error);
      for (const { caller, tokens } of listed.value) {
        const labels = caller.accessLabels.length === 0 ? 'no access labels' : caller.accessLabels.join(', ');
        deps.write(
          [
            caller.id,
            caller.name,
            labels,
            caller.canApprove ? 'approver' : 'not an approver',
            caller.revokedAt === null ? 'active' : `revoked ${caller.revokedAt}`,
          ].join('\t'),
        );
        for (const one of tokens) {
          deps.write(`\ttoken ${one.id}\t${one.revokedAt === null ? 'active' : `revoked ${one.revokedAt}`}`);
        }
      }
      if (listed.value.length === 0) deps.write('No callers.');
      return 0;
    }
    default: {
      const unhandled: never = command;
      throw new Error(`Unhandled command: ${JSON.stringify(unhandled)}`);
    }
  }
}
