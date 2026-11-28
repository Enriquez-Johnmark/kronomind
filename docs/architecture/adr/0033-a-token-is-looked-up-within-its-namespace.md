# A token is looked up within the namespace of the request, and found by its digest alone

Status: accepted, by the owner on 2026-11-28. Supersedes two points of [ADR 0030](0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md): the 403 for a namespace not allowed, and the `crypto.timingSafeEqual` confirmation.

The API finds a caller with `MemoryStore.findCallerByTokenDigest`, given the namespace in the request's path and the SHA-256 digest of its token, and the store matches both with indexed equality. A token of another namespace therefore matches no caller, and the request gets the same 401 with `error="invalid_token"` as an unknown token. No request gets 403. The store returns the caller without its digest, and the API compares nothing after the lookup.

## Why

- **A caller belongs to one namespace** ([ADR 0011](0011-namespace-on-every-row.md), FL-106). A lookup across namespaces, to tell "not yours" from "unknown", would read the rows of other namespaces.
- **"Not yours" and "unknown" should look the same** to whoever holds the token: a 403 would tell them the token is real.
- **There are no two digests to compare.** The comparison happens inside the lookup, on the digest of a 256-bit random token, so timing reveals at most where a guessed digest diverges from a stored one; finding a token from its digest is a preimage search on SHA-256. The store would have to return the digest for the API to compare it, and nothing else needs it.

## Alternatives rejected

- **403 for a namespace not allowed, as ADR 0030 said.** For the two reasons above.
- **Returning the digest and comparing with `timingSafeEqual`.** It adds a step that compares a value with the value it was just found by.

## Consequences

- The read log of FL-109 records a token of another namespace as a refused request with no caller, like an unknown token.
